import {
  MAX_GAP_MS,
  MIN_COVERAGE,
  TripConsumption,
  consumptionText,
  linearValue,
  pickFuelRateRef
} from './trip_consumption';

/** Oracle (§14): trapezoid computed independently over (tMs, value) pairs, skipping long gaps. */
function oracle(series: ReadonlyArray<readonly [number, number]>): number {
  let sum = 0;
  for (let i = 1; i < series.length; i++) {
    const dt = series[i][0] - series[i - 1][0];
    if (dt > 0 && dt <= MAX_GAP_MS) sum += ((series[i][1] + series[i - 1][1]) / 2) * (dt / 3_600_000);
  }
  return sum;
}

describe('linearValue', () => {
  it('decodes the catalog formulas of DID 113F, PID 5E and PID 0D', () => {
    expect(linearValue({ type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 100, offset: 0 }, [0x01, 0xf4])).toBe(5);
    expect(linearValue({ type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 20, offset: 0 }, [0x00, 0x64])).toBe(5);
    expect(linearValue({ type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 1, offset: 0 }, [121])).toBe(121);
  });

  it('signed raw, short raw and other decode types', () => {
    expect(linearValue({ type: 'BYTES_LINEAR', bytes: 2, signed: true }, [0xff, 0xfe])).toBe(-2);
    expect(linearValue({ type: 'BYTES_LINEAR', bytes: 2 }, [1])).toBeNull();
    expect(linearValue({ type: 'LINEAR' }, [1])).toBeNull();
    expect(linearValue(null, [1])).toBeNull();
  });
});

describe('pickFuelRateRef', () => {
  it('prefers DID 113F, then PID 5E, else null', () => {
    expect(pickFuelRateRef(['PID:0D', 'PID:5E', 'DID:113F'])).toBe('DID:113F');
    expect(pickFuelRateRef(['PID:0D', 'PID:5E'])).toBe('PID:5E');
    expect(pickFuelRateRef(['PID:0D', 'PID:10'])).toBeNull();
  });
});

describe('TripConsumption', () => {
  const speed: Array<[number, number]> = [];
  const fuel: Array<[number, number]> = [];
  for (let t = 0; t <= 600_000; t += 1_870) speed.push([t, 60 + 40 * Math.sin(t / 50_000)]);
  for (let t = 300; t <= 600_000; t += 2_100) fuel.push([t, Math.max(0, 4 + 3 * Math.cos(t / 30_000))]);

  it('integrates speed into km and L/h into litres (trapezoid)', () => {
    const c = new TripConsumption('DID:113F');
    for (const [t, v] of speed) c.add('PID:0D', t, v);
    for (const [t, v] of fuel) c.add('DID:113F', t, v);
    c.add('PID:5E', 1000, 99); // not the chosen fuel signal
    c.add('PID:0C', 1000, 3000);
    const s = c.snapshot();
    expect(s.distanceKm).toBeCloseTo(oracle(speed), 9);
    expect(s.fuelLitres).toBeCloseTo(oracle(fuel), 9);
  });

  it('does not bridge gaps over 20 s', () => {
    const series: Array<[number, number]> = [[0, 100], [10_000, 100], [10_000 + MAX_GAP_MS + 1, 100], [10_000 + MAX_GAP_MS + 11_000, 100]];
    const c = new TripConsumption(null);
    for (const [t, v] of series) c.add('PID:0D', t, v);
    const bridged = (100 * (series[3][0] - series[0][0])) / 3_600_000;
    const gap = (100 * (series[2][0] - series[1][0])) / 3_600_000;
    expect(c.snapshot().distanceKm).toBeCloseTo(oracle(series), 9);
    expect(c.snapshot().distanceKm).toBeCloseTo(bridged - gap, 9);
  });

  it('ignores out-of-order and non-finite samples', () => {
    const c = new TripConsumption(null);
    c.add('PID:0D', 1000, 50);
    c.add('PID:0D', 500, 50);
    c.add('PID:0D', 2000, Number.NaN);
    c.add('PID:0D', 3000, 50);
    expect(c.snapshot().distanceKm).toBeCloseTo((50 * 2000) / 3_600_000, 9);
  });

  it('without a fuel-rate signal fuelLitres is null', () => {
    expect(new TripConsumption(null).snapshot()).toEqual({ distanceKm: 0, fuelLitres: null, coveredMs: 0 });
  });
});

describe('consumptionText', () => {
  it('km, litres and L/100 km', () => {
    expect(consumptionText({ distanceKm: 12.43, fuelLitres: 0.6104 })).toBe(`12,4 km · 0,61 L · ${((0.6104 / 12.43) * 100).toFixed(1).replace('.', ',')} L/100 km`);
  });

  it('no ratio under 1 km, no litres without a fuel signal, nothing without a snapshot', () => {
    expect(consumptionText({ distanceKm: 0.4, fuelLitres: 0.03 })).toBe('0,4 km · 0,03 L');
    expect(consumptionText({ distanceKm: 12.4, fuelLitres: null })).toBe('12,4 km');
    expect(consumptionText(null)).toBeNull();
    expect(consumptionText({})).toBeNull();
  });
});

describe('SPEC 0082 coverage', () => {
  /** Oracle (§14): ms between consecutive samples that the trapezoid bridges. */
  const coveredOracle = (times: readonly number[]): number =>
    times.slice(1).reduce((sum, t, i) => (t - times[i] > 0 && t - times[i] <= MAX_GAP_MS ? sum + (t - times[i]) : sum), 0);

  it('coveredMs sums the bridged speed gaps only', () => {
    const times = [0, 1_500, 4_000, 4_000 + MAX_GAP_MS + 5, 40_000, 41_000, 41_000 + MAX_GAP_MS, 90_000];
    const c = new TripConsumption('DID:113F');
    for (const t of times) c.add('PID:0D', t, 50);
    c.add('DID:113F', 0, 4);
    c.add('DID:113F', 200_000, 4); // fuel does not count
    expect(c.snapshot().coveredMs).toBe(coveredOracle(times));
  });

  it('appends the integrated share below 90 % and hides it from 90 %', () => {
    const snap = { distanceKm: 19.9, fuelLitres: 0.95 };
    const base = consumptionText(snap);
    expect(consumptionText(snap, 0.523)).toBe(`${base} · 52 % del viaje`);
    expect(consumptionText(snap, MIN_COVERAGE)).toBe(base);
    expect(consumptionText(snap, null)).toBe(base);
    expect(consumptionText({ distanceKm: 0.2, fuelLitres: null }, 0.1)).toBe('0,2 km · 10 % del viaje');
  });
});
