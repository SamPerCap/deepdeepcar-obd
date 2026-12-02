/** SPEC 0051 — consumption and cost. Oracles are computed with the physical formula, not with hand-made numbers. */
import fc from 'fast-check';
import {
  airMassSpeedDensity,
  chooseFuelRoute,
  decodeSupportedPids,
  fuelLitersPerHour,
  litersPer100Km,
  sampleLitersPerHour,
  TripAccumulator,
  isDecelFuelCut,
  calibrateVolumetricEfficiency,
  FUEL_CUT_DETECTION,
  VE_LIMITS,
  DEFAULT_ENGINE,
  FUEL_CONSTANTS as F,
  type FuelSample
} from './fuel_consumption';

const sample = (p: Partial<FuelSample>): FuelSample => ({ tMs: 0, speedKmh: null, rpm: null, mafGPerS: null, mapKPa: null, iatC: null, trimPct: null, fuelStatus: null, lambda: null, ...p });

describe('route selection (runtime discovery)', () => {
  it('MAF if PID 10 exists; speed-density if 0B+0C+0F; otherwise null', () => {
    expect(chooseFuelRoute(new Set([0x10, 0x0b, 0x0c, 0x0f]))).toBe('maf');
    expect(chooseFuelRoute(new Set([0x0b, 0x0c, 0x0f]))).toBe('speedDensity');
    expect(chooseFuelRoute(new Set([0x0b, 0x0c]))).toBeNull();
  });

  it('support bitmap: 41 00 BE 1F A8 13 (J1979 example)', () => {
    const pids = decodeSupportedPids(0x00, Buffer.from([0xbe, 0x1f, 0xa8, 0x13]));
    expect(pids).toEqual([0x01, 0x03, 0x04, 0x05, 0x06, 0x07, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x13, 0x15, 0x1c, 0x1f, 0x20]);
  });
});

describe('formulas', () => {
  it('speed-density = ideal gas law', () => {
    const [map, rpm, iat] = [40, 2000, 25];
    const expected = ((map * 1000 * (DEFAULT_ENGINE.displacementL / 1000) * DEFAULT_ENGINE.volumetricEfficiency * (rpm / 120)) / (F.airGasConstant * (iat + 273.15))) * 1000;
    expect(airMassSpeedDensity(map, rpm, iat)).toBeCloseTo(expected, 10);
  });

  it('L/h from air and trims; never negative', () => {
    expect(fuelLitersPerHour(14.7)).toBeCloseTo((1 * 3600) / F.gasolineDensityGPerL, 10);
    expect(fuelLitersPerHour(14.7, 10)).toBeCloseTo((1.1 * 3600) / F.gasolineDensityGPerL, 10);
    expect(fuelLitersPerHour(14.7, -200)).toBe(0);
  });

  it('property: consumption grows with MAP and rpm (speed-density)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 20, max: 100 }), fc.integer({ min: 700, max: 6000 }), fc.integer({ min: 1, max: 50 }), (map, rpm, d) => {
        const base = sampleLitersPerHour(sample({ mapKPa: map, rpm, iatC: 20 }), 'speedDensity')!;
        expect(sampleLitersPerHour(sample({ mapKPa: map + d, rpm, iatC: 20 }), 'speedDensity')!).toBeGreaterThan(base);
        expect(sampleLitersPerHour(sample({ mapKPa: map, rpm: rpm + d, iatC: 20 }), 'speedDensity')!).toBeGreaterThan(base);
      })
    );
  });

  it('L/100 km only with a minimum speed; engine stopped = 0 L/h', () => {
    expect(litersPer100Km(6, 60)).toBeCloseTo(10, 10);
    expect(litersPer100Km(1, F.minSpeedForPer100Kmh - 1)).toBeNull();
    expect(sampleLitersPerHour(sample({ rpm: 0 }), 'maf')).toBe(0);
    expect(sampleLitersPerHour(sample({ rpm: 800 }), 'maf')).toBeNull();
  });
});

describe('TripAccumulator', () => {
  it('constant speed and consumption: litres and km = rate × time, cost = litres × price', () => {
    const maf = 10;
    const lPerH = fuelLitersPerHour(maf);
    const trip = new TripAccumulator('maf');
    const stepMs = 2000;
    const n = 1800; // 1 h
    for (let i = 0; i <= n; i++) trip.add(sample({ tMs: i * stepMs, rpm: 2000, speedKmh: 90, mafGPerS: maf }));
    const hours = (n * stepMs) / 3_600_000;
    const t = trip.totals(1.6);
    expect(t.liters).toBeCloseTo(lPerH * hours, 6);
    expect(t.km).toBeCloseTo(90 * hours, 6);
    expect(t.cost).toBeCloseTo(t.liters * 1.6, 10);
    expect(t.avgLPer100Km).toBeCloseTo((lPerH / 90) * 100, 6);
  });

  it('gaps larger than maxGapMs are not integrated', () => {
    const trip = new TripAccumulator('maf');
    trip.add(sample({ tMs: 0, rpm: 2000, speedKmh: 50, mafGPerS: 5 }));
    trip.add(sample({ tMs: F.maxGapMs + 1, rpm: 2000, speedKmh: 50, mafGPerS: 5 }));
    expect(trip.totals(1.6)).toMatchObject({ liters: 0, km: 0, durationMs: 0, avgLPer100Km: null });
  });

  it('samples without data do not break the integration', () => {
    const trip = new TripAccumulator('speedDensity');
    expect(trip.add(sample({ tMs: 0, rpm: 2000, speedKmh: 50 }))).toEqual({ lPerH: null, lPer100Km: null });
    expect(trip.totals(1.6).liters).toBe(0);
  });
});

describe('real mixture and fuel cut-off (Audit P1-6)', () => {
  const air = airMassSpeedDensity(60, 2300, 30);
  const cruise = { rpm: 2300, mapKPa: 60, iatC: 30, speedKmh: 90 };

  it('commanded lambda < 1 (enriched at full load) increases consumption by 1/λ', () => {
    const base = sampleLitersPerHour(sample({ ...cruise, fuelStatus: 0x02, lambda: 1 }), 'speedDensity') as number;
    const rich = sampleLitersPerHour(sample({ ...cruise, fuelStatus: 0x04, lambda: 0.88 }), 'speedDensity') as number;
    expect(rich).toBeCloseTo(base / 0.88, 9);
    expect(base).toBeCloseTo(fuelLitersPerHour(air), 9);
  });

  it('PID 03 = 04 with very lean commanded λ → deceleration cut-off → 0 L/h', () => {
    expect(sampleLitersPerHour(sample({ rpm: 1800, mapKPa: 25, iatC: 30, speedKmh: 50, fuelStatus: 0x04, lambda: 1.999 }), 'speedDensity')).toBe(0);
  });

  it('PID 03 = 04 without PID 44: cut-off if the intake is almost closed above idle', () => {
    const cut = sample({ rpm: 1800, mapKPa: FUEL_CUT_DETECTION.maxMapKPa - 1, iatC: 30, speedKmh: 50, fuelStatus: 0x04 });
    expect(isDecelFuelCut(cut)).toBe(true);
    expect(sampleLitersPerHour(cut, 'speedDensity')).toBe(0);
    // Same state 04 at full load (high MAP) is not a cut-off: it is enrichment.
    expect(isDecelFuelCut(sample({ ...cut, mapKPa: 140 }))).toBe(false);
  });

  it('without PID 03 no cut-off is detected (no guessing)', () => {
    expect(isDecelFuelCut(sample({ rpm: 1800, mapKPa: 25, iatC: 30, speedKmh: 50 }))).toBe(false);
  });

  it('the trip adds no fuel during the cut-off but does add distance', () => {
    const acc = new TripAccumulator('speedDensity');
    const cut = { rpm: 1800, mapKPa: 25, iatC: 30, speedKmh: 50, fuelStatus: 0x04, lambda: 1.999 };
    acc.add(sample({ tMs: 0, ...cut }));
    acc.add(sample({ tMs: 2000, ...cut }));
    const t = acc.totals(1.6);
    expect(t.liters).toBe(0);
    expect(t.km).toBeCloseTo((50 * 2000) / 3_600_000, 9);
  });
});

describe('VE calibration with refuelings (Audit P1-6)', () => {
  it('scales VE by real / estimated litres', () => {
    expect(calibrateVolumetricEfficiency(0.9, 40, 44)).toBeCloseTo(0.9 * (44 / 40), 12);
  });
  it('is bounded to a physical range and rejects invalid data', () => {
    expect(calibrateVolumetricEfficiency(0.9, 10, 100)).toBe(VE_LIMITS.max);
    expect(calibrateVolumetricEfficiency(0.9, 100, 10)).toBe(VE_LIMITS.min);
    expect(calibrateVolumetricEfficiency(0.9, 0, 40)).toBe(0.9);
  });
});
