/** SPEC 0064 RF5 — length of one readings window. */
export const READING_WINDOW_MS = 60_000;
/** Distinct refs kept per window; the rest only count in `droppedRefs`. */
export const MAX_WINDOW_REFS = 64;

export type ReadingOutcome =
  | { ok: true; value: number; unit: string; latencyMs: number }
  | { ok: false; reason: string; latencyMs: number };

export interface RefStats {
  n: number;
  ok: number;
  fail: Record<string, number>;
  min: number | null;
  max: number | null;
  last: number | null;
  unit: string | null;
  latMsAvg: number;
  latMsMax: number;
}

export interface ReadingWindowSummary {
  windowStartMs: number;
  /** From the first to the last sample of the window. */
  windowMs: number;
  refs: Record<string, RefStats>;
  droppedRefs?: number;
}

interface Acc extends RefStats {
  latSum: number;
}

/**
 * Pure accumulator of read outcomes per ref (no timers, no IO). `record`
 * returns the closed window when a sample arrives READING_WINDOW_MS or more
 * after the window started; `flush` closes the current one.
 */
export class ReadingWindow {
  private start: number | null = null;
  private lastAt = 0;
  private refs = new Map<string, Acc>();
  private dropped = 0;

  record(key: string, outcome: ReadingOutcome, now: number): ReadingWindowSummary | null {
    const closed = this.start !== null && now - this.start >= READING_WINDOW_MS ? this.flush() : null;
    if (this.start === null) this.start = now;
    this.lastAt = now;
    let acc = this.refs.get(key);
    if (!acc) {
      if (this.refs.size >= MAX_WINDOW_REFS) {
        this.dropped++;
        return closed;
      }
      acc = { n: 0, ok: 0, fail: {}, min: null, max: null, last: null, unit: null, latMsAvg: 0, latMsMax: 0, latSum: 0 };
      this.refs.set(key, acc);
    }
    acc.n++;
    acc.latSum += outcome.latencyMs;
    acc.latMsMax = Math.max(acc.latMsMax, outcome.latencyMs);
    if (outcome.ok) {
      acc.ok++;
      acc.unit = outcome.unit;
      if (Number.isFinite(outcome.value)) {
        acc.last = outcome.value;
        acc.min = acc.min === null ? outcome.value : Math.min(acc.min, outcome.value);
        acc.max = acc.max === null ? outcome.value : Math.max(acc.max, outcome.value);
      }
    } else {
      acc.fail[outcome.reason] = (acc.fail[outcome.reason] ?? 0) + 1;
    }
    return closed;
  }

  flush(): ReadingWindowSummary | null {
    if (this.start === null) return null;
    const refs: Record<string, RefStats> = {};
    for (const [key, { latSum, ...stats }] of this.refs) {
      refs[key] = { ...stats, latMsAvg: Math.round(latSum / stats.n) };
    }
    const summary: ReadingWindowSummary = { windowStartMs: this.start, windowMs: this.lastAt - this.start, refs };
    if (this.dropped > 0) summary.droppedRefs = this.dropped;
    this.start = null;
    this.refs = new Map();
    this.dropped = 0;
    return summary;
  }
}
