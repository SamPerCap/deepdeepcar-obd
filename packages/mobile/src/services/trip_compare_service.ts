import { applyCorrection } from '@/core/value_objects/sensor_correction';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { formulaStrategies, type FormulaStrategy } from '@/infrastructure/odx_formula_strategies';
import { catalogIndex, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import { correctionFor } from '@/infrastructure/sensor_corrections';
import { compareTrips, type CompareSignal, type CompareTrip, type TimedValue, type TripComparison } from '@/lib/trip_compare';
import type { TripChunk, TripSignal } from '@/lib/trip_format';
import { sqliteTripStore, type StoredTripSummary, type TripStore } from '@/services/trip_repository';

/** SPEC 0087 RF4/RF5 — loads two stored trips, decodes them and compares them. */

/** Bytes needed to hold an integer payload (0 → 1). */
const byteLength = (n: number): number => Math.max(1, Math.ceil(Math.log2(n + 1) / 8));

/** Inverse of `trip_format.ts:rawValue`; `length` restores the leading zero bytes the integer lost. */
export function rawToBytes(raw: number | string, length: number): Buffer | null {
  if (typeof raw === 'string') return /^([0-9A-F]{2})+$/.test(raw) ? Buffer.from(raw, 'hex') : null;
  if (!Number.isSafeInteger(raw) || raw < 0) return null;
  const size = Math.max(length, byteLength(raw));
  const out = Buffer.alloc(size);
  for (let i = size - 1, rest = raw; i >= 0; i--, rest = Math.floor(rest / 256)) out[i] = rest % 256;
  return out;
}

/**
 * The payload of a signal has one length, but a stored trip does not always tell it: older recordings
 * saved the length of the formula in `bytes`, and the formula may read only the first bytes. The
 * largest value seen shows the real length.
 */
export function payloadLength(signal: Pick<TripSignal, 'bytes'>, decodeBytes: number, raws: readonly (number | string)[]): number {
  let length = Math.max(signal.bytes ?? 1, decodeBytes);
  for (const raw of raws) if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) length = Math.max(length, byteLength(raw));
  return length;
}

function decodeSignal(signal: TripSignal, def: SensorDefinition, samples: readonly (readonly [number, number | string])[]): CompareSignal {
  const formula = toOdxFormula(def);
  // Same cast as ODXTranslator.parse: TS cannot correlate the union with its strategy. The translator
  // itself is not used because it rounds to 0.1, too coarse for volts and lambda.
  const strategy = formulaStrategies[formula.type] as FormulaStrategy;
  const correction = correctionFor(signal.ref);
  const length = payloadLength(signal, def.decode.type === 'BYTES_LINEAR' ? def.decode.bytes : 1, samples.map((s) => s[1]));
  const points: TimedValue[] = [];
  for (const [t, raw] of samples) {
    const bytes = rawToBytes(raw, length);
    if (!bytes || (def.decode.type === 'BYTES_LINEAR' && bytes.length < def.decode.bytes)) continue;
    const v = strategy(formula, bytes);
    if (!Number.isFinite(v) || (def.min !== undefined && v < def.min) || (def.max !== undefined && v > def.max)) continue;
    points.push({ t, v: correction ? applyCorrection(v, correction) : v });
  }
  points.sort((x, y) => x.t - y.t);
  return { ref: signal.ref, name: def.name, unit: def.unit, decimals: def.decimals, points };
}

/**
 * Pure over the bundled catalog: stored chunks → decoded series. The CURRENT catalog decodes, not the
 * formula stored with the trip, so a formula corrected between two trips does not look like a change
 * in the car. Signals without a catalog entry are left out.
 */
export function decodeTrip(signals: readonly TripSignal[], chunks: readonly TripChunk[], catalog: ReadonlyMap<string, SensorDefinition> = catalogIndex()): CompareTrip {
  const samples = signals.map(() => [] as [number, number | string][]);
  for (const chunk of chunks) for (const [sig, t, raw] of chunk.s) samples[sig]?.push([t, raw]);
  return signals.flatMap((signal, i) => {
    const def = catalog.get(signal.ref);
    return def && samples[i].length > 0 && def.decode.type !== 'BITFIELD' ? [decodeSignal(signal, def, samples[i])] : [];
  });
}

/** Finished trips with samples, newest first. */
export async function listComparableTrips(store: TripStore = sqliteTripStore): Promise<StoredTripSummary[]> {
  return (await store.listTrips()).filter((t) => t.endedAt !== null && t.samples > 0);
}

/** @throws when one of the trips no longer exists. */
export async function compareStoredTrips(olderId: number, newerId: number, store: TripStore = sqliteTripStore): Promise<TripComparison> {
  const load = async (id: number): Promise<CompareTrip> => {
    const trip = await store.loadTrip(id);
    if (!trip) throw new Error(`Viaje ${id} no encontrado.`);
    return decodeTrip(trip.meta.signals, trip.chunks);
  };
  // One after the other: a long trip is several megabytes of JSON.
  const older = await load(olderId);
  return compareTrips(older, await load(newerId));
}
