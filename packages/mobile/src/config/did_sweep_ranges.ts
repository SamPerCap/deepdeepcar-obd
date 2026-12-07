/**
 * SPEC 0065 RF1 — DID ranges of the exploratory sweep per unit (request address), at 0x100 granularity.
 * Source: `docs/research/2026-12-06_max_coverage.md` §6 (high bytes used by OBDb VAG signalsets per header).
 * Units without an entry (gearbox, park assist…) get the common ranges only.
 */
export interface DidRange {
  readonly start: number;
  readonly end: number;
}

const block = (hi: number): DidRange => ({ start: hi << 8, end: (hi << 8) | 0xff });
const blocks = (from: number, to: number): DidRange[] => {
  const out: DidRange[] = [];
  for (let hi = from; hi <= to; hi++) out.push(block(hi));
  return out;
};

export const DEFAULT_SWEEP_RANGES: Readonly<Record<string, readonly DidRange[]>> = {
  '7E0': [...blocks(0x10, 0x1b), ...blocks(0x20, 0x2c), ...blocks(0x38, 0x46), ...blocks(0x4e, 0x58), block(0xf4)],
  '714': [block(0x10), block(0x20), block(0x22), block(0x26)],
  '710': [block(0x12), block(0x15), block(0x22), block(0x2a), block(0x4f), block(0x55)],
  '746': [block(0x08), block(0x26), block(0x27), block(0x42), block(0x48), block(0x4e)],
  '713': [block(0x03), block(0x18), block(0x20), block(0x2b)],
  '712': [block(0x18)],
  '715': [block(0x23)],
  '70E': [block(0x19)],
  '70B': [block(0x18)],
  '773': [block(0x18)],
  '767': [block(0x08), block(0x24)]
};

/** Every unit: ISO 14229-1 identification F180-F1FF, VW_Flash 0400-04FF (flash state) and 0600-06FF (coding). */
export const COMMON_SWEEP_RANGES: readonly DidRange[] = [{ start: 0xf180, end: 0xf1ff }, block(0x04), block(0x06)];

/** Identifying DIDs never swept: serial number, FAZIT, VIN (read elsewhere or never). */
export const EXCLUDED_SWEEP_DIDS: ReadonlySet<number> = new Set([0xf18c, 0xf17c, 0xf190]);

/** A custom range from the UI covers at most this many DIDs. */
export const MAX_CUSTOM_RANGE_DIDS = 0x1000;

/** Chunk size: progress and statistics are persisted per chunk. */
export const SWEEP_CHUNK_DIDS = 0x100;

/** Measured on the car (0000-00FF on 7E0: 256 DIDs ≈ 30 s). Shown as an estimate only. */
export const SWEEP_SECONDS_PER_REQUEST = 0.12;

/** Pause between two sweep requests (RF2), on top of the mutex. */
export const SWEEP_DELAY_MS = 30;

/** Back-off after NRC 0x21 (busy) or three consecutive timeouts, before the single retry. */
export const SWEEP_BACKOFF_MS = 1000;

/** Default plan of one unit: its own ranges plus the common ones. */
export function defaultRangesFor(ecu: string): DidRange[] {
  return [...(DEFAULT_SWEEP_RANGES[ecu.toUpperCase()] ?? []), ...COMMON_SWEEP_RANGES];
}

/**
 * SPEC 0071 RF5 — background order: small units first so they finish in early trips; units not
 * listed follow by fewest pending DIDs; the engine (~14k DIDs) goes last unless an order names it.
 */
export const DEFAULT_SWEEP_ORDER: readonly string[] = ['714', '710', '746', '713', '712', '715'];

/** SPEC 0071 RF1: wait after a session appears before the background sweep starts (connect flow, quick read, link tuning). */
export const SWEEP_START_DELAY_MS = 10_000;

/** SPEC 0071 RF2: this many NO_RESPONSE in a row = ignition off / unit asleep: the run ends without recording them. */
export const SWEEP_SILENT_RUN = 8;

/** SPEC 0071 RF2: retry after a silent run, on the same connection. */
export const SWEEP_SILENT_RETRY_MS = 60_000;

/** SPEC 0071 RF4: bus sharing of the background sweep. */
export interface SweepPacingConfig {
  /** Most of the bus time the sweep holds while a trip is logging. */
  readonly tripShare: number;
  /** Longest burst while idle / while a trip logs. */
  readonly burstMaxMs: number;
  /** Under a trip a burst also lasts at most this fraction of the fast-tier period. */
  readonly tripPeriodShare: number;
  /** Longest burst while another feature polls (Home, En vivo): it waits at most this long. */
  readonly liveBurstMaxMs: number;
  /** Most DIDs in one burst. */
  readonly maxBurst: number;
  /** Pause between bursts when no trip is logging. */
  readonly gapMs: number;
  /** Pause while a fast trip signal is late by a period or more (starvation guard). */
  readonly guardPauseMs: number;
}

export const SWEEP_PACING: SweepPacingConfig = {
  tripShare: 0.2,
  burstMaxMs: 1500,
  tripPeriodShare: 0.75,
  liveBurstMaxMs: 500,
  maxBurst: 16,
  gapMs: SWEEP_DELAY_MS,
  guardPauseMs: 2000
};

/** SPEC 0071 RF4: another transport op within this window = the bus is in `live` use. */
export const SWEEP_LIVE_WINDOW_MS = 3000;
