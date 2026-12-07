import { SWEEP_PACING } from '@/config/did_sweep_ranges';
import { recordSweepBurst } from '@/services/throughput_log';

/**
 * SPEC 0071 RF4/RF7 — bus time held by the background DID sweep, including the burst in progress.
 * The trip logger subtracts the sweep's time from its own read time (otherwise it would take the
 * wait for a burst as link latency, stretch its periods and leave the bus idle) and records the
 * sweep's requests per trip. No imports of the sweep runner or the trip service (both read this).
 */
export class SweepBusMeter {
  private requests = 0;
  private busyMs = 0;
  private since: number | null = null;

  /** A burst got the transport mutex at `now`. */
  acquired(now: number): void {
    this.since = now;
  }

  /** The burst of `requests` DIDs gave the mutex back at `now`. */
  released(requests: number, now: number): void {
    if (this.since !== null) this.busyMs += Math.max(0, now - this.since);
    this.since = null;
    this.requests += requests;
  }

  /** Bus time held so far, the burst in progress included. */
  busyAt(now: number): number {
    return this.busyMs + (this.since !== null ? Math.max(0, now - this.since) : 0);
  }

  stats(now: number): { requests: number; busyMs: number; share: number } {
    return { requests: this.requests, busyMs: this.busyAt(now), share: SWEEP_PACING.tripShare };
  }
}

/** The app's meter (one sweep at a time). */
export const sweepBusMeter = new SweepBusMeter();

export function sweepBusStats(): { requests: number; busyMs: number; share: number } {
  return sweepBusMeter.stats(Date.now());
}

/** Default burst observer of the app wiring: meter + the `throughput` log row. */
export function sweepBurstObserver(meter: SweepBusMeter = sweepBusMeter, now: () => number = Date.now): { acquired(): void; released(n: number, heldMs: number): void } {
  return {
    acquired: () => meter.acquired(now()),
    released: (n, heldMs) => {
      meter.released(n, now());
      recordSweepBurst(n, heldMs, now());
    }
  };
}
