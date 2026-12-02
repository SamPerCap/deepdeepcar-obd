/**
 * SPEC 0051 — instantaneous consumption and trip cost (pure).
 * Two routes, chosen at runtime according to the PIDs the ECU declares:
 *  - MAF: PID 10 (g/s) → fuel = air / AFR.
 *  - speed-density (EA211 without mass air flow meter): air = MAP·Vd·VE·(rpm/120) / (R·T).
 */

export type FuelRoute = 'maf' | 'speedDensity';

export interface EngineProfile {
  /** Displacement in litres. Default 0.999 (Ibiza 6F 1.0 TSI EA211, confirmed by the user 2026-11-28). */
  readonly displacementL: number;
  /** Mean volumetric efficiency. With absolute MAP the turbo overpressure already enters the formula; a TSI's VE is around 0.85-0.95 (not calibrated against refuelings). */
  readonly volumetricEfficiency: number;
}

export const DEFAULT_ENGINE: EngineProfile = { displacementL: 0.999, volumetricEfficiency: 0.9 };

export const FUEL_CONSTANTS = {
  stoichiometricAfr: 14.7, // petrol E5-E10 approx.
  gasolineDensityGPerL: 745,
  airGasConstant: 287.05, // J/(kg·K)
  minSpeedForPer100Kmh: 3,
  maxGapMs: 10_000 // larger gaps (connection loss) are not integrated
} as const;

const F = FUEL_CONSTANTS;

/** Route available according to the supported PIDs (bitmaps 01 00/20/40). null if there is no data to estimate. */
export function chooseFuelRoute(supported: ReadonlySet<number>): FuelRoute | null {
  if (supported.has(0x10)) return 'maf';
  if (supported.has(0x0b) && supported.has(0x0c) && supported.has(0x0f)) return 'speedDensity';
  return null;
}

/** Mode 01 support bitmap (`41 PP A B C D`): bit 7 of A = PID PP+1. */
export function decodeSupportedPids(base: number, data: Buffer): number[] {
  const out: number[] = [];
  for (let i = 0; i < 32; i++) {
    if (data[i >> 3] & (0x80 >> (i & 7))) out.push(base + i + 1);
  }
  return out;
}

/** Air (g/s) by speed-density. mapKPa absolute, iatC of the intake air. */
export function airMassSpeedDensity(mapKPa: number, rpm: number, iatC: number, engine: EngineProfile = DEFAULT_ENGINE): number {
  const kgPerS = (mapKPa * 1000 * (engine.displacementL / 1000) * engine.volumetricEfficiency * (rpm / 120)) / (F.airGasConstant * (iatC + 273.15));
  return kgPerS * 1000;
}

/**
 * Fuel in L/h from air in g/s. With fuel trims (optional) it corrects the real mixture;
 * with commanded lambda (PID 44, optional) the target AFR is 14.7·λ (λ < 1 = enriched at full load).
 */
export function fuelLitersPerHour(airGPerS: number, trimPct = 0, lambda = 1): number {
  const fuelGPerS = (airGPerS / (F.stoichiometricAfr * lambda)) * (1 + trimPct / 100);
  return (Math.max(0, fuelGPerS) * 3600) / F.gasolineDensityGPerL;
}

/** L/100 km if there is enough speed; null when stopped (L/h is shown). */
export function litersPer100Km(lPerH: number, speedKmh: number): number | null {
  return speedKmh >= F.minSpeedForPer100Kmh ? (lPerH / speedKmh) * 100 : null;
}

export interface FuelSample {
  readonly tMs: number;
  readonly speedKmh: number | null; // 0D
  readonly rpm: number | null; // 0C
  readonly mafGPerS: number | null; // 10
  readonly mapKPa: number | null; // 0B
  readonly iatC: number | null; // 0F
  readonly trimPct: number | null; // 06 + 07
  /** Audit P1-6: PID 03 byte A (fuel system status, bank 1). */
  readonly fuelStatus: number | null;
  /** Audit P1-6: PID 44, commanded lambda. */
  readonly lambda: number | null;
}

/**
 * Audit P1-6 — fuel cut-off detection on overrun. PID 03 = 0x04 means «open loop
 * by load OR deceleration cut-off»: they are told apart by the commanded lambda (≥ lambdaCut: the ECU
 * does not inject) or, without PID 44, by an almost closed intake with rpm above idle. Without PID 03
 * nothing is guessed. Indicative thresholds, not verified on the TSI.
 */
export const FUEL_CUT_DETECTION = { status: 0x04, lambdaCut: 1.5, maxMapKPa: 40, minRpm: 1100 } as const;
/** Plausible commanded λ to apply to consumption (out of range = odd data, ignored). */
const LAMBDA_RANGE = { min: 0.6, max: 1.3 } as const;

export function isDecelFuelCut(s: FuelSample): boolean {
  const D = FUEL_CUT_DETECTION;
  if (s.fuelStatus !== D.status) return false;
  if (s.lambda !== null) return s.lambda >= D.lambdaCut;
  return s.mapKPa !== null && s.rpm !== null && s.mapKPa < D.maxMapKPa && s.rpm > D.minRpm;
}

/** Audit P1-6 — physical limits of the calibrated VE. */
export const VE_LIMITS = { min: 0.6, max: 1.2 } as const;

/**
 * Audit P1-6 — calibrates VE with a refueling: the estimate scales linearly with VE in speed-density,
 * so VE' = VE · real / estimated, bounded. Non-positive data → VE unchanged.
 */
export function calibrateVolumetricEfficiency(currentVe: number, estimatedLiters: number, refueledLiters: number): number {
  if (!(estimatedLiters > 0) || !(refueledLiters > 0)) return currentVe;
  return Math.min(VE_LIMITS.max, Math.max(VE_LIMITS.min, currentVe * (refueledLiters / estimatedLiters)));
}

/** L/h of a sample via the given route; null if data is missing. rpm 0 → 0 (engine stopped). */
export function sampleLitersPerHour(s: FuelSample, route: FuelRoute, engine: EngineProfile = DEFAULT_ENGINE): number | null {
  if (s.rpm === 0) return 0;
  if (isDecelFuelCut(s)) return 0;
  let air: number | null = null;
  if (route === 'maf') air = s.mafGPerS;
  else if (s.mapKPa !== null && s.rpm !== null && s.iatC !== null) air = airMassSpeedDensity(s.mapKPa, s.rpm, s.iatC, engine);
  const lambda = s.lambda !== null && s.lambda >= LAMBDA_RANGE.min && s.lambda <= LAMBDA_RANGE.max ? s.lambda : 1;
  return air === null ? null : fuelLitersPerHour(air, s.trimPct ?? 0, lambda);
}

export interface TripTotals {
  readonly liters: number;
  readonly km: number;
  readonly durationMs: number;
  readonly avgLPer100Km: number | null;
  readonly cost: number;
}

/** Integrates fuel and distance by trapezoids; ignores gaps > maxGapMs. */
export class TripAccumulator {
  private liters = 0;
  private km = 0;
  private durationMs = 0;
  private last: { tMs: number; lPerH: number; speed: number } | null = null;

  constructor(
    private readonly route: FuelRoute,
    private readonly engine: EngineProfile = DEFAULT_ENGINE
  ) {}

  add(s: FuelSample): { lPerH: number | null; lPer100Km: number | null } {
    const lPerH = sampleLitersPerHour(s, this.route, this.engine);
    const speed = s.speedKmh;
    if (lPerH === null || speed === null) return { lPerH, lPer100Km: null };
    if (this.last) {
      const dt = s.tMs - this.last.tMs;
      if (dt > 0 && dt <= F.maxGapMs) {
        const h = dt / 3_600_000;
        this.liters += ((lPerH + this.last.lPerH) / 2) * h;
        this.km += ((speed + this.last.speed) / 2) * h;
        this.durationMs += dt;
      }
    }
    this.last = { tMs: s.tMs, lPerH, speed };
    return { lPerH, lPer100Km: litersPer100Km(lPerH, speed) };
  }

  totals(pricePerL: number): TripTotals {
    return {
      liters: this.liters,
      km: this.km,
      durationMs: this.durationMs,
      avgLPer100Km: this.km > 0.1 ? (this.liters / this.km) * 100 : null,
      cost: this.liters * pricePerL
    };
  }
}
