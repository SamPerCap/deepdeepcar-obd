import {
  DEFAULT_SWEEP_ORDER,
  EXCLUDED_SWEEP_DIDS,
  MAX_CUSTOM_RANGE_DIDS,
  SWEEP_CHUNK_DIDS,
  SWEEP_SECONDS_PER_REQUEST,
  type DidRange
} from '@/config/did_sweep_ranges';

/**
 * SPEC 0065 RF1 — pure planning of the exploratory DID sweep: ranges per unit → ordered chunks of
 * at most 256 DIDs aligned to 0x100, minus identifying DIDs and minus what a previous run already
 * probed (resume), unless `rescan`.
 */

/** One unit of work: persisted (progress + statistics) when it ends or when the sweep stops inside it. */
export interface SweepChunk {
  readonly ecu: string;
  readonly start: number;
  readonly end: number;
  /** DIDs still to probe, ascending. */
  readonly ids: readonly number[];
}

/** RF3: one row of `did_sweep_progress`. `doneUntil` = last DID probed (start - 1 = none). */
export interface SweepProgress {
  readonly ecu: string;
  readonly start: number;
  readonly end: number;
  readonly doneUntil: number;
  readonly startedAt: number;
  readonly updatedAt: number;
}

export interface CustomRange extends DidRange {
  readonly ecu: string;
}

export interface PlanOptions {
  /** Ignore previous progress: probe everything again. */
  readonly rescan?: boolean;
  /** Extra ranges added from the UI (validated by `validateCustomRange`). */
  readonly custom?: readonly CustomRange[];
}

export class InvalidSweepRangeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidSweepRangeError';
    Object.setPrototypeOf(this, InvalidSweepRangeError.prototype);
  }
}

const MAX_DID = 0xffff;

/** Throws InvalidSweepRangeError (Spanish message, shown as is) for a range the sweep would not accept. */
export function validateCustomRange(range: CustomRange): CustomRange {
  const { ecu, start, end } = range;
  if (!/^[0-9A-F]{3}$/i.test(ecu)) throw new InvalidSweepRangeError('Centralita no válida.');
  if (![start, end].every((n) => Number.isInteger(n) && n >= 0 && n <= MAX_DID)) {
    throw new InvalidSweepRangeError('El rango debe estar entre 0000 y FFFF.');
  }
  if (end < start) throw new InvalidSweepRangeError('El final del rango es menor que el inicio.');
  if (end - start + 1 > MAX_CUSTOM_RANGE_DIDS) throw new InvalidSweepRangeError('Como máximo 4096 códigos por rango.');
  return { ecu: ecu.toUpperCase(), start, end };
}

/** UI text («1100», «11FF») → validated range. */
export function parseCustomRange(ecu: string, startHex: string, endHex: string): CustomRange {
  const hex = (s: string): number => (/^[0-9A-F]{1,4}$/i.test(s.trim()) ? parseInt(s.trim(), 16) : NaN);
  return validateCustomRange({ ecu, start: hex(startHex), end: hex(endHex) });
}

/** Sorted, overlapping or adjacent ranges joined. */
export function mergeRanges(ranges: readonly DidRange[]): DidRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const out: DidRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) out[out.length - 1] = { start: last.start, end: Math.max(last.end, r.end) };
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/** DIDs of `ecu` some previous run already probed (union of every progress row's done part). */
export function doneRanges(progress: readonly SweepProgress[], ecu: string): DidRange[] {
  const key = ecu.toUpperCase();
  return mergeRanges(
    progress
      .filter((p) => p.ecu.toUpperCase() === key && p.doneUntil >= p.start)
      .map((p) => ({ start: p.start, end: Math.min(p.doneUntil, p.end) }))
  );
}

const inRanges = (did: number, ranges: readonly DidRange[]): boolean => ranges.some((r) => did >= r.start && did <= r.end);

/** Splits a range at 0x100 boundaries. */
function alignedPieces(range: DidRange): DidRange[] {
  const out: DidRange[] = [];
  for (let cur = range.start; cur <= range.end; ) {
    const end = Math.min(range.end, cur | (SWEEP_CHUNK_DIDS - 1));
    out.push({ start: cur, end });
    cur = end + 1;
  }
  return out;
}

/**
 * Ordered plan: units in the given order, chunks ascending. Chunks with nothing left to probe are dropped.
 * `ranges` maps a unit to its ranges (e.g. `defaultRangesFor`); a unit missing there only gets its custom ranges.
 */
export function planSweep(
  units: readonly string[],
  ranges: Readonly<Record<string, readonly DidRange[]>>,
  progress: readonly SweepProgress[],
  options: PlanOptions = {}
): SweepChunk[] {
  const plan: SweepChunk[] = [];
  const seen = new Set<string>();
  for (const unit of units) {
    const ecu = unit.toUpperCase();
    if (seen.has(ecu)) continue;
    seen.add(ecu);
    const custom = (options.custom ?? []).filter((c) => c.ecu.toUpperCase() === ecu);
    const done = options.rescan ? [] : doneRanges(progress, ecu);
    for (const range of mergeRanges([...(ranges[ecu] ?? ranges[unit] ?? []), ...custom])) {
      for (const piece of alignedPieces(range)) {
        const ids: number[] = [];
        for (let did = piece.start; did <= piece.end; did++) {
          if (!EXCLUDED_SWEEP_DIDS.has(did) && !inRanges(did, done)) ids.push(did);
        }
        if (ids.length > 0) plan.push({ ecu, start: piece.start, end: piece.end, ids });
      }
    }
  }
  return plan;
}

/** Requests the plan still needs (per unit when `ecu` is given). */
export function plannedRequests(plan: readonly SweepChunk[], ecu?: string): number {
  return plan.filter((c) => ecu === undefined || c.ecu === ecu.toUpperCase()).reduce((n, c) => n + c.ids.length, 0);
}

/** RF6: estimated duration in seconds (requests × measured 0.12 s), rounded up. */
export function estimateSweepSeconds(requests: number): number {
  return Math.ceil(requests * SWEEP_SECONDS_PER_REQUEST);
}

/** «≈ 28 min», «≈ 45 s» (Spanish UI text, always labelled as an estimate by the caller). */
export function formatSweepEstimate(seconds: number): string {
  if (seconds < 60) return `≈ ${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `≈ ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `≈ ${h} h` : `≈ ${h} h ${m} min`;
}

/** 4-hex uppercase form of a DID ('00FF'). */
export const didHex = (did: number): string => did.toString(16).toUpperCase().padStart(4, '0');

/**
 * SPEC 0071 RF5 — background order: the configured order first (default: small units, so they finish
 * in early trips), then the remaining units by fewest pending DIDs, the engine last unless the order
 * names it. Names not present are ignored; duplicates dropped.
 */
export function orderSweepUnits(
  units: readonly string[],
  remaining: Readonly<Record<string, number>>,
  order: readonly string[] = DEFAULT_SWEEP_ORDER
): string[] {
  const present = [...new Set(units.map((u) => u.toUpperCase()))];
  const first = [...new Set(order.map((u) => u.toUpperCase()))].filter((u) => present.includes(u));
  const engine = '7E0';
  const rest = present
    .filter((u) => !first.includes(u))
    .sort((a, b) => Number(a === engine) - Number(b === engine) || (remaining[a] ?? 0) - (remaining[b] ?? 0) || a.localeCompare(b));
  return [...first, ...rest];
}

/** SPEC 0071 RF5: `ecu` moved to the front of `order` (the advanced screen's «Primero»). */
export function moveUnitFirst(order: readonly string[], ecu: string): string[] {
  const key = ecu.toUpperCase();
  return [key, ...order.map((u) => u.toUpperCase()).filter((u) => u !== key)];
}
