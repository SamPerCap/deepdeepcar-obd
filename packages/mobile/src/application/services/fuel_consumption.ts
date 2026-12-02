/**
 * SPEC 0051 — consumo instantáneo y coste del trayecto (puro).
 * Dos rutas, elegidas en tiempo de ejecución según los PIDs que la ECU declara:
 *  - MAF: PID 10 (g/s) → combustible = aire / AFR.
 *  - speed-density (EA211 sin caudalímetro): aire = MAP·Vd·VE·(rpm/120) / (R·T).
 */

export type FuelRoute = 'maf' | 'speedDensity';

export interface EngineProfile {
  /** Cilindrada en litros. Por defecto 0.999 (Ibiza 6F 1.0 TSI EA211, confirmado por el usuario 2026-11-28). */
  readonly displacementL: number;
  /** Rendimiento volumétrico medio. Con MAP absoluto la sobrepresión del turbo ya entra en la fórmula; la VE de un TSI ronda 0.85-0.95 (sin calibrar contra repostajes). */
  readonly volumetricEfficiency: number;
}

export const DEFAULT_ENGINE: EngineProfile = { displacementL: 0.999, volumetricEfficiency: 0.9 };

export const FUEL_CONSTANTS = {
  stoichiometricAfr: 14.7, // gasolina E5-E10 aprox.
  gasolineDensityGPerL: 745,
  airGasConstant: 287.05, // J/(kg·K)
  minSpeedForPer100Kmh: 3,
  maxGapMs: 10_000 // huecos mayores (pérdida de conexión) no se integran
} as const;

const F = FUEL_CONSTANTS;

/** Ruta disponible según los PIDs soportados (bitmaps 01 00/20/40). null si no hay datos para estimar. */
export function chooseFuelRoute(supported: ReadonlySet<number>): FuelRoute | null {
  if (supported.has(0x10)) return 'maf';
  if (supported.has(0x0b) && supported.has(0x0c) && supported.has(0x0f)) return 'speedDensity';
  return null;
}

/** Bitmap de soporte de modo 01 (`41 PP A B C D`): bit 7 de A = PID PP+1. */
export function decodeSupportedPids(base: number, data: Buffer): number[] {
  const out: number[] = [];
  for (let i = 0; i < 32; i++) {
    if (data[i >> 3] & (0x80 >> (i & 7))) out.push(base + i + 1);
  }
  return out;
}

/** Aire (g/s) por speed-density. mapKPa absoluta, iatC del aire de admisión. */
export function airMassSpeedDensity(mapKPa: number, rpm: number, iatC: number, engine: EngineProfile = DEFAULT_ENGINE): number {
  const kgPerS = (mapKPa * 1000 * (engine.displacementL / 1000) * engine.volumetricEfficiency * (rpm / 120)) / (F.airGasConstant * (iatC + 273.15));
  return kgPerS * 1000;
}

/**
 * Combustible en L/h a partir del aire en g/s. Con fuel trims (opcional) corrige la mezcla real;
 * con lambda comandada (PID 44, opcional) el AFR objetivo es 14,7·λ (λ < 1 = enriquecido a plena carga).
 */
export function fuelLitersPerHour(airGPerS: number, trimPct = 0, lambda = 1): number {
  const fuelGPerS = (airGPerS / (F.stoichiometricAfr * lambda)) * (1 + trimPct / 100);
  return (Math.max(0, fuelGPerS) * 3600) / F.gasolineDensityGPerL;
}

/** L/100 km si hay velocidad suficiente; null parado (se muestra L/h). */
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
  /** P1-6: PID 03 byte A (estado del sistema de combustible, banco 1). */
  readonly fuelStatus: number | null;
  /** P1-6: PID 44, lambda comandada. */
  readonly lambda: number | null;
}

/**
 * P1-6 — detección del corte de inyección en retención. PID 03 = 0x04 significa «lazo abierto
 * por carga O corte en deceleración»: se distingue por la lambda comandada (≥ lambdaCut: la ECU
 * no inyecta) o, sin PID 44, por admisión casi cerrada con rpm por encima del ralentí. Sin PID 03
 * no se adivina. Umbrales orientativos, sin verificar en el TSI.
 */
export const FUEL_CUT_DETECTION = { status: 0x04, lambdaCut: 1.5, maxMapKPa: 40, minRpm: 1100 } as const;
/** λ comandada plausible para aplicar al consumo (fuera de rango = dato raro, se ignora). */
const LAMBDA_RANGE = { min: 0.6, max: 1.3 } as const;

export function isDecelFuelCut(s: FuelSample): boolean {
  const D = FUEL_CUT_DETECTION;
  if (s.fuelStatus !== D.status) return false;
  if (s.lambda !== null) return s.lambda >= D.lambdaCut;
  return s.mapKPa !== null && s.rpm !== null && s.mapKPa < D.maxMapKPa && s.rpm > D.minRpm;
}

/** P1-6 — límites físicos de la VE calibrada. */
export const VE_LIMITS = { min: 0.6, max: 1.2 } as const;

/**
 * P1-6 — calibra la VE con un repostaje: la estimación escala linealmente con la VE en speed-density,
 * así que VE' = VE · reales / estimados, acotada. Datos no positivos → VE sin cambios.
 */
export function calibrateVolumetricEfficiency(currentVe: number, estimatedLiters: number, refueledLiters: number): number {
  if (!(estimatedLiters > 0) || !(refueledLiters > 0)) return currentVe;
  return Math.min(VE_LIMITS.max, Math.max(VE_LIMITS.min, currentVe * (refueledLiters / estimatedLiters)));
}

/** L/h de una muestra por la ruta indicada; null si faltan datos. rpm 0 → 0 (motor parado). */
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

/** Integra por trapecios combustible y distancia; ignora huecos > maxGapMs. */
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
