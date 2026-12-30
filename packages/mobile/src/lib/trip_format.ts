import { tierFor, type TierPeriods, type TripTier } from '@/lib/trip_scheduler';

/**
 * SPEC 0069 RF5 — `ddc-trip` v1: the file the trip logger exports, meant for machine analysis.
 * Pure encoder/decoder; the format is documented in docs/TRIP_FORMAT.md (change both together and
 * bump TRIP_FORMAT_VERSION).
 */
export const TRIP_FORMAT = 'ddc-trip';
export const TRIP_FORMAT_VERSION = 1;

/** A signal of the trip, sent once in the file header. Index in `signals` = signal id everywhere else. */
export interface TripSignal {
  readonly ref: string;
  /** English catalog name (`nameEn`); null for a raw code without catalog entry. */
  readonly name: string | null;
  readonly unit: string | null;
  /** Catalog `decode` object as is (BYTES_LINEAR / LINEAR / BITFIELD); null = raw only. */
  readonly decode: unknown;
  /** Decode validity range [min, max]. */
  readonly valid: readonly [number, number] | null;
  /** SPEC 0068 physical display range [min, max]. */
  readonly display: readonly [number, number] | null;
  readonly tier: TripTier;
  /** Length of the answer in bytes, when known: the logger corrects the initial value with the first reads. */
  readonly bytes: number | null;
}

/** Raw sample: [signal index, ms since trip start, raw]. */
export type TripSample = readonly [number, number, number | string];
/** Event: [ms since trip start, type, signal index or null, info or null]. */
export type TripEvent = [number, string, number | null, Record<string, unknown> | null];

/** What the logger writes to SQLite per batch. */
export interface TripChunk {
  readonly s: readonly TripSample[];
  readonly e: readonly TripEvent[];
}

export interface TripMeta {
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly endReason: string | null;
  readonly appVersion: string;
  readonly signals: readonly TripSignal[];
  /**
   * `rps` = measured requests/s, `sps` = signals/s (SPEC 0070: a packed request carries several), `link` =
   * the connection's link tuning (physicalObd, countHint, multiPid, multiDid). `sps`/`link` are absent in
   * trips recorded before SPEC 0070 (additive, still version 1).
   */
  readonly scheduler: {
    targetsMs: TierPeriods;
    periodsMs: TierPeriods;
    rps: number | null;
    sps?: number | null;
    link?: Readonly<Record<string, boolean | string | null>> | null;
    /** SPEC 0071 RF7: the background DID sweep during this trip (null when it never ran; absent before 0071). */
    sweep?: TripSweepStats | null;
    /** SPEC 0082: refs read first on their own period (speed, fuel rate); null without any; absent before 0082. */
    critical?: { readonly refs: readonly string[]; readonly periodMs: number } | null;
    /** SPEC 0083: the groups of unknown codes a study trip read; null in a normal trip; absent before 0083. */
    study?: TripStudyInfo | null;
  };
}

/** SPEC 0083 RF7: one entry per pass over a group; times in ms since the trip start (`endMs` null = cut by the stop). */
export interface TripStudyInfo {
  readonly groupSize: number;
  readonly targetReads: number;
  readonly groups: readonly { readonly refs: readonly string[]; readonly startMs: number; readonly endMs: number | null }[];
}

/** SPEC 0071 RF7: sweep requests during the trip, the time they held the bus and the share cap. */
export interface TripSweepStats {
  share: number;
  requests: number;
  busyMs: number;
  /** Sweep requests per second of bus time it held. */
  rps: number | null;
}

export interface TripSignalStats {
  n: number;
  fail: number;
  hz: number;
  failBy: Record<string, number>;
}

export interface TripFile {
  format: typeof TRIP_FORMAT;
  version: number;
  tripId: number;
  startDay: string;
  durationMs: number;
  endReason: string | null;
  appVersion: string;
  context: unknown;
  scheduler: TripMeta['scheduler'];
  signals: TripSignal[];
  series: { t: number[]; v: (number | string)[] }[];
  events: TripEvent[];
  stats: TripSignalStats[];
}

/** Payloads up to this many bytes are written as an integer (exact below 2^53). */
const MAX_INT_BYTES = 6;
/** A 17-char VIN inside an ASCII payload (no I/O/Q). */
const VIN_PATTERN = /[A-HJ-NPR-Z0-9]{17}/;

/** RF5/RF6: big-endian unsigned integer of the payload, or uppercase hex when longer; a VIN is masked. */
export function rawValue(bytes: ArrayLike<number>): number | string {
  const arr = Array.from(bytes);
  if (arr.length > 0 && arr.length <= MAX_INT_BYTES) return arr.reduce((acc, b) => acc * 256 + b, 0);
  if (VIN_PATTERN.test(String.fromCharCode(...arr))) return 'VIN-MASKED';
  return arr.map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Bytes needed to hold an integer payload (0 → 1). */
export const byteLength = (n: number): number => Math.max(1, Math.ceil(Math.log2(n + 1) / 8));

/**
 * RF5 events: consecutive failures of one signal with the same reason are one `fail` event
 * `{ r, n, last }`, updated in place while it is in the unflushed buffer. A success, another reason
 * or a flush (`closeAll`) ends the run.
 */
export class FailRunTracker {
  private readonly open = new Map<number, TripEvent>();

  /**
   * Returns the event to append, or null when it was merged into the open run. `type` 'decode_fail'
   * (bytes arrived, formula rejected them) keeps the first run's `raw` hex in `extra`.
   */
  fail(sig: number, t: number, reason: string, type: 'fail' | 'decode_fail' = 'fail', extra: Record<string, unknown> = {}): TripEvent | null {
    const run = this.open.get(sig);
    const info = run?.[3];
    if (run && info && run[1] === type && info.r === reason) {
      info.n = (info.n as number) + 1;
      info.last = t;
      return null;
    }
    const event: TripEvent = [t, type, sig, { r: reason, n: 1, last: t, ...extra }];
    this.open.set(sig, event);
    return event;
  }

  success(sig: number): void {
    this.open.delete(sig);
  }

  closeAll(): void {
    this.open.clear();
  }
}

/**
 * A declared length the values exceed was the formula's. 0 means nobody measured it: exported as unknown,
 * because the values only give a minimum (PID 01 answers four bytes and the first is often 0).
 */
function correctLength(signal: TripSignal, minBytes: number): TripSignal {
  if (signal.bytes === null || (signal.bytes > 0 && signal.bytes >= minBytes)) return signal;
  return { ...signal, bytes: signal.bytes === 0 ? null : minBytes };
}

const startDay = (epochMs: number): string => new Date(epochMs).toISOString().slice(0, 10);
const round3 = (x: number): number => Math.round(x * 1000) / 1000;

/** Pure: chunks (chronological) → the `ddc-trip` file. `context` is passed already anonymised. */
export function encodeTripFile(meta: TripMeta, chunks: readonly TripChunk[], tripId: number, context: unknown = null): TripFile {
  const series = meta.signals.map(() => ({ t: [] as number[], v: [] as (number | string)[] }));
  const lastT = meta.signals.map(() => 0);
  // Trips stored before the logger noted the answer length may declare the formula's length, or 0.
  const minBytes = meta.signals.map(() => 0);
  const stats: TripSignalStats[] = meta.signals.map(() => ({ n: 0, fail: 0, hz: 0, failBy: {} }));
  const events: TripEvent[] = [];
  let maxT = 0;
  for (const chunk of chunks) {
    for (const [sig, t, raw] of chunk.s) {
      const s = series[sig];
      if (!s) continue;
      s.t.push(Math.max(0, t - lastT[sig]));
      s.v.push(raw);
      lastT[sig] = t;
      if (typeof raw === 'number') minBytes[sig] = Math.max(minBytes[sig], byteLength(raw));
      stats[sig].n++;
      maxT = Math.max(maxT, t);
    }
    for (const event of chunk.e) {
      events.push(event);
      const [t, type, sig, info] = event;
      maxT = Math.max(maxT, t);
      if ((type === 'fail' || type === 'decode_fail') && sig !== null && stats[sig] && info) {
        const n = typeof info.n === 'number' ? info.n : 1;
        const reason = String(info.r);
        stats[sig].fail += n;
        stats[sig].failBy[reason] = (stats[sig].failBy[reason] ?? 0) + n;
      }
    }
  }
  const durationMs = meta.endedAt !== null ? Math.max(0, meta.endedAt - meta.startedAt) : maxT;
  for (const st of stats) st.hz = durationMs > 0 ? round3(st.n / (durationMs / 1000)) : 0;
  return {
    format: TRIP_FORMAT,
    version: TRIP_FORMAT_VERSION,
    tripId,
    startDay: startDay(meta.startedAt),
    durationMs,
    endReason: meta.endReason,
    appVersion: meta.appVersion,
    context,
    scheduler: meta.scheduler,
    signals: meta.signals.map((s, i) => correctLength(s, minBytes[i])),
    series,
    events,
    stats
  };
}

export interface DecodedTrip {
  signals: TripSignal[];
  /** Per signal (same index): samples with absolute ms since trip start. */
  samples: { tMs: number; raw: number | string }[][];
}

/** Pure inverse of the series encoding (round-trip tests; reference for consumers). */
export function decodeTripFile(input: unknown): DecodedTrip {
  const file = input as Partial<TripFile>;
  if (file.format !== TRIP_FORMAT || file.version !== TRIP_FORMAT_VERSION) {
    throw new Error(`not a ${TRIP_FORMAT} v${TRIP_FORMAT_VERSION} file`);
  }
  const signals = file.signals ?? [];
  const samples = signals.map((_, i) => {
    const s = file.series?.[i] ?? { t: [], v: [] };
    let t = 0;
    return s.t.map((dt, k) => {
      t += dt;
      return { tMs: t, raw: s.v[k] };
    });
  });
  return { signals: [...signals], samples };
}

interface DiscoveredCodeLike {
  readonly kind: 'PID' | 'DID';
  readonly id: string;
  readonly ecuAddress: string;
  readonly status: string;
  readonly payloadLength?: number;
}

interface CatalogEntryLike {
  readonly nameEn: string;
  readonly unit: string;
  readonly decode: unknown;
  readonly min?: number;
  readonly max?: number;
  readonly display?: { min: number; max: number };
  readonly vizKind: string;
  readonly category: string;
}

const ENGINE = '7E0';
/** ISO 14229 identification DIDs (VIN F190, serials, part numbers): never logged (RF6). */
const isIdentificationDid = (kind: string, id: string): boolean => kind === 'DID' && /^F1[0-9A-F]{2}$/.test(id);
/** Mode 01 support bitmaps 00/20/40/…/E0. */
const isBitmapPid = (kind: string, id: string): boolean => kind === 'PID' && parseInt(id, 16) % 0x20 === 0;

/**
 * RF2: the trip's signals = every SUPPORTED code of the persisted discovery, engine PIDs first, then
 * engine DIDs, then each unit by address. Dropped: support bitmaps, PIDs of non-engine ECUs (mode 01 is
 * broadcast), identification DIDs F1xx (privacy). `lookup(catalogKey)` gives the catalog entry.
 */
export function selectTripSignals(
  codes: readonly DiscoveredCodeLike[],
  lookup: (key: string) => CatalogEntryLike | undefined
): TripSignal[] {
  const group = (c: DiscoveredCodeLike): string => (c.ecuAddress === ENGINE ? (c.kind === 'PID' ? '0' : '1') : `2${c.ecuAddress}`);
  const seen = new Set<string>();
  return codes
    .filter((c) => c.status === 'SUPPORTED' && !isBitmapPid(c.kind, c.id) && !isIdentificationDid(c.kind, c.id))
    .filter((c) => c.kind === 'DID' || c.ecuAddress === ENGINE)
    .map((c, order) => ({ c, order }))
    .sort((a, b) => (group(a.c) < group(b.c) ? -1 : group(a.c) > group(b.c) ? 1 : a.order - b.order))
    .map(({ c }) => {
      const ref = c.ecuAddress === ENGINE ? `${c.kind}:${c.id}` : `${c.kind}:${c.id}@${c.ecuAddress}`;
      const def = lookup(ref);
      const decodeBytes = (def?.decode as { bytes?: unknown } | undefined)?.bytes;
      return {
        ref,
        name: def?.nameEn ?? null,
        unit: def?.unit ?? null,
        decode: def?.decode ?? null,
        valid: def && def.min !== undefined && def.max !== undefined ? ([def.min, def.max] as const) : null,
        display: def?.display ? ([def.display.min, def.display.max] as const) : null,
        tier: tierFor(ref, def),
        // The answer may be longer than the formula reads (PID 14: voltage in A, fuel trim in B).
        bytes: Math.max(c.payloadLength ?? 0, typeof decodeBytes === 'number' ? decodeBytes : 0) || null
      };
    })
    .filter((s) => (seen.has(s.ref) ? false : (seen.add(s.ref), true)));
}
