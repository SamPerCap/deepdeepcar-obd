import { pollTarget } from '@/lib/poll_plan';
import type { TripSignal } from '@/lib/trip_format';
import { FUEL_RATE_REFS, SPEED_REF } from '@/lib/trip_consumption';

/**
 * SPEC 0083 RF1 — what a study trip reads: the codes nobody can name yet, in small groups, plus the
 * known signals they are compared with. Pure.
 */

/** Read right before every block of study codes: what most engine values follow (rpm, manifold pressure). */
export const STUDY_BLOCK_REFS: readonly string[] = ['PID:0C', 'PID:0B'];
/** References that change slowly: load, coolant, oil, intake air, rail pressure, voltage, fuel level. */
export const STUDY_MEDIUM_REFS: readonly string[] = ['PID:04', 'PID:05', 'DID:11BD', 'PID:0F', 'PID:23', 'PID:42', 'DID:14B4'];
export const STUDY_GROUP_SIZE = 12;
/** Longest payload that is compared as one number. */
const MAX_STUDY_BYTES = 4;

/** What earlier trips told about a code: successful reads and whether its value ever changed. */
export interface StudyEntry {
  readonly n: number;
  readonly changed: boolean;
}
export type StudyRecord = Readonly<Record<string, StudyEntry>>;

const isCandidate = (s: TripSignal): boolean =>
  s.decode === null && s.bytes !== null && s.bytes >= 1 && s.bytes <= MAX_STUDY_BYTES && /^DID:(?!F1)/.test(s.ref);

/** Refs of the unknown numeric codes (DIDs without a catalog entry, 1 to 4 bytes), in discovery order. */
export function studyCandidates(signals: readonly TripSignal[]): string[] {
  return signals.filter(isCandidate).map((s) => s.ref);
}

/** The signals of a study trip: every candidate and the references the car offers. */
export function studySignals(signals: readonly TripSignal[]): TripSignal[] {
  const references = new Set([SPEED_REF, ...FUEL_RATE_REFS, ...STUDY_BLOCK_REFS, ...STUDY_MEDIUM_REFS]);
  return signals.filter((s) => references.has(s.ref) || isCandidate(s));
}

/** 0 = changed before (most promising), 1 = not judged (fewer than two reads), 2 = never changed. */
const rank = (e: StudyEntry | undefined): number => (e?.changed ? 0 : e === undefined || e.n < 2 ? 1 : 2);

/** Groups in reading order; inside a group the codes of one header are together. */
export function planStudyGroups(candidates: readonly string[], record: StudyRecord, size: number = STUDY_GROUP_SIZE): string[][] {
  const reads = (ref: string): number => record[ref]?.n ?? 0;
  const ordered = candidates
    .map((ref, order) => ({ ref, order }))
    .sort((a, b) => rank(record[a.ref]) - rank(record[b.ref]) || reads(a.ref) - reads(b.ref) || a.order - b.order)
    .map(({ ref }) => ref);
  const groups: string[][] = [];
  for (let i = 0; i < ordered.length; i += size) {
    const group = ordered.slice(i, i + size);
    const targets = [...new Set(group.map(pollTarget))];
    groups.push(targets.flatMap((t) => group.filter((ref) => pollTarget(ref) === t)));
  }
  return groups;
}

export function mergeStudyRecord(base: StudyRecord, added: StudyRecord): StudyRecord {
  const out: Record<string, StudyEntry> = { ...base };
  for (const [ref, e] of Object.entries(added)) {
    const prev = out[ref];
    out[ref] = { n: (prev?.n ?? 0) + e.n, changed: (prev?.changed ?? false) || e.changed };
  }
  return out;
}

/** The stored JSON; anything unreadable counts as «nothing studied yet». */
export function parseStudyRecord(json: string | null | undefined): StudyRecord {
  let data: unknown;
  try {
    data = JSON.parse(json ?? '');
  } catch {
    return {};
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
  const out: Record<string, StudyEntry> = {};
  for (const [ref, value] of Object.entries(data)) {
    const e = value as Partial<StudyEntry> | null;
    if (e && Number.isInteger(e.n) && (e.n as number) >= 0 && typeof e.changed === 'boolean') out[ref] = { n: e.n as number, changed: e.changed };
  }
  return out;
}
