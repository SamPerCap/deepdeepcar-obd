import type { SweepPacingConfig } from '@/config/did_sweep_ranges';

/**
 * SPEC 0071 RF4 — how the background DID sweep shares the bus with the trip logger and the live
 * poller. The sweep holds the transport mutex for a burst of DIDs of one unit (one header/filter
 * switch per burst instead of per DID), then releases it and pauses. Pure decisions plus a small
 * pacer over ports (the app wires them to the transport queue at `background` priority).
 */

/** `study`: a study trip (SPEC 0083) wants the whole bus, the sweep waits; `trip`: a trip is logging (a greedy reader); `live`: another feature used the bus lately; `idle`: nobody else. */
export type BusUse = 'idle' | 'live' | 'trip' | 'study';

export interface BusContext {
  readonly use: BusUse;
  /** Current fast-tier period of the trip (null without a trip). */
  readonly fastPeriodMs: number | null;
  /** Worst lateness of a fast-tier trip signal, in periods (0 = none late). */
  readonly fastLag: number;
}

export const IDLE_CONTEXT: BusContext = { use: 'idle', fastPeriodMs: null, fastLag: 0 };

/**
 * Longest time one burst may hold the bus. Under a trip also at most `tripPeriodShare` of the fast
 * period: a fast signal that falls due during a burst waits less than one period for it.
 */
export function burstBudgetMs(ctx: BusContext, cfg: SweepPacingConfig): number {
  if (ctx.use === 'live') return cfg.liveBurstMaxMs;
  if (ctx.use === 'trip' && ctx.fastPeriodMs !== null) return Math.min(cfg.burstMaxMs, ctx.fastPeriodMs * cfg.tripPeriodShare);
  return cfg.burstMaxMs;
}

/** What the pacer has measured: per-DID latency inside a burst and the extra cost of a burst's first request (header/filter switch). */
export interface BurstLatency {
  /** Steady per-request latency (2nd+ request of a burst); null until measured. */
  readonly steadyMs: number | null;
  /** Extra time of a burst's first request over the steady latency. */
  readonly switchMs: number;
}

/**
 * DIDs in the next burst: (budget − switch cost) / steady latency, 1..maxBurst. Until the steady
 * latency is known the burst is 2 DIDs (the second one measures it).
 */
export function burstSize(latency: BurstLatency, ctx: BusContext, cfg: SweepPacingConfig): number {
  if (ctx.use === 'study') return 1; // a sweep that starts during a study trip: one DID, then it waits
  if (latency.steadyMs === null || latency.steadyMs <= 0) return 2;
  const n = Math.floor((burstBudgetMs(ctx, cfg) - latency.switchMs) / latency.steadyMs);
  return Math.max(1, Math.min(cfg.maxBurst, n));
}

/**
 * Pause after a burst that held the bus `busyMs`. Under a trip the sweep keeps `tripShare` of the bus
 * time, charging itself also `switchMs` for the header switch back that the trip's next request pays.
 */
export function pauseAfterBurst(busyMs: number, ctx: BusContext, cfg: SweepPacingConfig, switchMs = 0): number {
  if (ctx.use !== 'trip') return cfg.gapMs;
  const cost = Math.max(0, busyMs) + Math.max(0, switchMs);
  return Math.max(cfg.gapMs, Math.ceil((cost * (1 - cfg.tripShare)) / cfg.tripShare));
}

/** Starvation guard: a fast trip signal is a whole period late. */
export const isStarving = (ctx: BusContext): boolean => ctx.use === 'trip' && ctx.fastLag >= 1;

/** SPEC 0083 RF4: no sweep requests at all until the study trip ends. */
export const isPaused = (ctx: BusContext): boolean => ctx.use === 'study';

export interface PacerPorts {
  context(): BusContext;
  /** Resolves once the sweep holds the transport mutex (rejects when the queue is cancelled: link lost). */
  acquire(): Promise<void>;
  /** Gives the mutex back (no-op when not held). */
  release(): void;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  now(): number;
  /** A burst got the bus (observability). */
  onAcquire?(): void;
  /** One burst ended: its requests and how long it held the bus (observability). */
  onBurst?(requests: number, heldMs: number): void;
}

export interface PacerStats {
  readonly requests: number;
  /** Time the sweep held the bus (header switches included). */
  readonly busyMs: number;
  readonly bursts: number;
}

const LATENCY_ALPHA = 0.3;
const ewma = (prev: number, sample: number): number => prev + LATENCY_ALPHA * (sample - prev);

/**
 * Burst bookkeeping: `request` runs one exchange inside the current lease (acquiring one when
 * none is held), `afterProbe` ends the burst when it is full (release + pause, starvation guard),
 * `release` ends it early (before a sleep, a back-off, a chunk write or a 10 03).
 */
export class SweepPacer {
  private held = false;
  private heldSince = 0;
  private inBurst = 0;
  private target = 1;
  private steady: number | null = null;
  private switchCost = 0;
  private requests = 0;
  private busyMs = 0;
  private bursts = 0;
  private lastBusy = 0;
  /** First request of the first burst, until the steady latency is known. */
  private firstTook: number | null = null;

  constructor(
    private readonly ports: PacerPorts,
    private readonly cfg: SweepPacingConfig
  ) {}

  async request<T>(exchange: () => Promise<T>): Promise<T> {
    if (!this.held) {
      await this.ports.acquire();
      this.held = true;
      this.heldSince = this.ports.now();
      this.ports.onAcquire?.();
      this.inBurst = 0;
      this.bursts++;
      this.target = burstSize(this.latency(), this.ports.context(), this.cfg);
    }
    const started = this.ports.now();
    this.requests++;
    this.inBurst++;
    const first = this.inBurst === 1;
    try {
      return await exchange();
    } finally {
      const took = this.ports.now() - started;
      if (first) {
        if (this.steady !== null) this.switchCost = ewma(this.switchCost, Math.max(0, took - this.steady));
        else this.firstTook = took;
      } else {
        this.steady = this.steady === null ? took : ewma(this.steady, took);
        if (this.firstTook !== null) {
          this.switchCost = Math.max(0, this.firstTook - this.steady);
          this.firstTook = null;
        }
      }
    }
  }

  latency(): BurstLatency {
    return { steadyMs: this.steady, switchMs: this.switchCost };
  }

  /** After one DID: when the burst is full, release and pause as the bus context says. */
  async afterProbe(signal?: AbortSignal): Promise<void> {
    if (this.held && this.inBurst < this.target) return;
    this.release();
    await this.ports.sleep(pauseAfterBurst(this.lastBusy, this.ports.context(), this.cfg, this.switchCost), signal);
    const blocked = (): boolean => {
      const ctx = this.ports.context();
      return isStarving(ctx) || isPaused(ctx);
    };
    while (!signal?.aborted && blocked()) await this.ports.sleep(this.cfg.guardPauseMs, signal);
  }

  release(): void {
    if (!this.held) return;
    this.held = false;
    this.lastBusy = this.ports.now() - this.heldSince;
    this.busyMs += this.lastBusy;
    this.ports.release();
    this.ports.onBurst?.(this.inBurst, this.lastBusy);
  }

  isHeld(): boolean {
    return this.held;
  }

  stats(): PacerStats {
    return { requests: this.requests, busyMs: this.busyMs, bursts: this.bursts };
  }
}
