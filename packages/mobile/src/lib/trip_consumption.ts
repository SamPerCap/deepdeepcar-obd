/**
 * SPEC 0081 RF2 — distance and fuel of a trip, integrated as the samples arrive. Pure (no clock,
 * no IO): the trip logger feeds it every successful read of the speed and fuel-rate signals.
 *
 * Trapezoid between consecutive samples of the same signal; a gap longer than MAX_GAP_MS is not
 * bridged (reconnects, ignition off), so a lost minute counts as nothing rather than as a guess.
 * Fuel comes only from a signal the ECU measures (DID 113F on VAG, else the standard PID 5E);
 * without one, `fuelLitres` stays null and nothing is estimated from MAP or MAF.
 */
export const SPEED_REF = 'PID:0D';
/** Fuel-rate signals in L/h, preferred first. */
export const FUEL_RATE_REFS: readonly string[] = ['DID:113F', 'PID:5E'];
/** Longest gap between two samples that is still integrated. */
export const MAX_GAP_MS = 20_000;
/** L/100 km is shown only past this distance (below it the ratio is noise). */
export const MIN_KM_FOR_RATIO = 1;
/** SPEC 0082: below this share of the trip integrated, the card says how much it covers. */
export const MIN_COVERAGE = 0.9;

export interface TripConsumptionSnapshot {
  readonly distanceKm: number;
  /** null when the trip has no fuel-rate signal. */
  readonly fuelLitres: number | null;
  /** SPEC 0082: ms between speed samples that were integrated (gaps up to MAX_GAP_MS). */
  readonly coveredMs: number;
}

/** Pure: value of a catalog BYTES_LINEAR decode over big-endian raw bytes; null for anything else. */
export function linearValue(decode: unknown, raw: ArrayLike<number>): number | null {
  const d = decode as { type?: unknown; bytes?: unknown; mul?: unknown; div?: unknown; offset?: unknown; signed?: unknown } | null;
  if (!d || d.type !== 'BYTES_LINEAR' || typeof d.bytes !== 'number' || raw.length < d.bytes) return null;
  let n = 0;
  for (let i = 0; i < d.bytes; i++) n = n * 256 + raw[i];
  if (d.signed === true && n >= 2 ** (8 * d.bytes - 1)) n -= 2 ** (8 * d.bytes);
  const mul = typeof d.mul === 'number' ? d.mul : 1;
  const div = typeof d.div === 'number' && d.div !== 0 ? d.div : 1;
  const offset = typeof d.offset === 'number' ? d.offset : 0;
  return (n * mul) / div + offset;
}

/** Pure: the fuel-rate ref to integrate among the trip's signals, or null. */
export function pickFuelRateRef(refs: readonly string[]): string | null {
  return FUEL_RATE_REFS.find((r) => refs.includes(r)) ?? null;
}

class TrapezoidIntegral {
  private last: { t: number; v: number } | null = null;
  /** Sum of value × hours. */
  total = 0;
  /** Bridged time, ms. */
  coveredMs = 0;

  add(tMs: number, value: number): void {
    if (!Number.isFinite(value)) return;
    const prev = this.last;
    if (prev && tMs > prev.t && tMs - prev.t <= MAX_GAP_MS) {
      this.total += ((prev.v + value) / 2) * ((tMs - prev.t) / 3_600_000);
      this.coveredMs += tMs - prev.t;
    }
    if (!prev || tMs >= prev.t) this.last = { t: tMs, v: value };
  }
}

export class TripConsumption {
  private readonly speed = new TrapezoidIntegral();
  private readonly fuel: TrapezoidIntegral | null;

  /** `fuelRef`: from `pickFuelRateRef`; null = the car offers none. */
  constructor(private readonly fuelRef: string | null) {
    this.fuel = fuelRef === null ? null : new TrapezoidIntegral();
  }

  /** A decoded sample (km/h for speed, L/h for fuel); other refs are ignored. */
  add(ref: string, tMs: number, value: number): void {
    if (ref === SPEED_REF) this.speed.add(tMs, value);
    else if (ref === this.fuelRef) this.fuel?.add(tMs, value);
  }

  snapshot(): TripConsumptionSnapshot {
    return { distanceKm: this.speed.total, fuelLitres: this.fuel ? this.fuel.total : null, coveredMs: this.speed.coveredMs };
  }
}

const decimal = (n: number, digits: number): string => n.toFixed(digits).replace('.', ',');

/**
 * Pure: «12,4 km · 0,61 L · 4,9 L/100 km»; litres only with a fuel signal, the ratio only past 1 km.
 * SPEC 0082: with a `coverage` (integrated share of the trip) under MIN_COVERAGE, « · 52 % del viaje».
 */
export function consumptionText(snapshot: Partial<TripConsumptionSnapshot> | null | undefined, coverage?: number | null): string | null {
  if (!snapshot || typeof snapshot.distanceKm !== 'number') return null;
  const { distanceKm, fuelLitres } = snapshot;
  const parts = [`${decimal(distanceKm, 1)} km`];
  if (typeof fuelLitres === 'number') {
    parts.push(`${decimal(fuelLitres, 2)} L`);
    if (distanceKm >= MIN_KM_FOR_RATIO) parts.push(`${decimal((fuelLitres / distanceKm) * 100, 1)} L/100 km`);
  }
  if (typeof coverage === 'number' && coverage < MIN_COVERAGE) parts.push(`${Math.round(coverage * 100)} % del viaje`);
  return parts.join(' · ');
}
