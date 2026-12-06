import { logInfo } from '@/lib/logger';

/**
 * SPEC 0070 RF6 — bus requests vs signals read, one `throughput` log row per window (no timers:
 * the window closes on the first record after it expires). `rps`/`sps` are over the time spent on
 * the bus (`busyMs`), so idle gaps between polls do not hide the link's real capacity.
 */
export const THROUGHPUT_WINDOW_MS = 60_000;

interface WindowState {
  start: number;
  requests: number;
  signals: number;
  busyMs: number;
}

let state: WindowState | null = null;
let describeLink: () => unknown = () => null;

/** What the log row says about the link levers (sensor_reader registers the active session's tuning). */
export function setThroughputLinkDescriber(fn: () => unknown): void {
  describeLink = fn;
}

function roll(now: number): WindowState {
  if (state !== null && now - state.start >= THROUGHPUT_WINDOW_MS) flushThroughput(now);
  if (state === null) state = { start: now, requests: 0, signals: 0, busyMs: 0 };
  return state;
}

export function recordBusRequest(busyMs: number, now: number = Date.now()): void {
  try {
    const s = roll(now);
    s.requests++;
    s.busyMs += Math.max(0, busyMs);
  } catch {
    /* observability never breaks a read */
  }
}

export function recordSignal(now: number = Date.now()): void {
  try {
    roll(now).signals++;
  } catch {
    /* never throws */
  }
}

const per = (n: number, ms: number): number | null => (ms > 0 ? Math.round((n * 100_000) / ms) / 100 : null);

/** Writes the current window (if it saw any request) and starts a new one. */
export function flushThroughput(now: number = Date.now()): void {
  try {
    const s = state;
    state = null;
    if (s === null || s.requests === 0) return;
    logInfo('throughput', 'link throughput window', {
      windowMs: now - s.start,
      requests: s.requests,
      signals: s.signals,
      busyMs: s.busyMs,
      rps: per(s.requests, s.busyMs),
      sps: per(s.signals, s.busyMs),
      link: describeLink()
    });
  } catch {
    /* never throws */
  }
}

/** Tests only. */
export function resetThroughputForTests(): void {
  state = null;
  describeLink = () => null;
}
