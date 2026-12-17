import { isNonEngineRef, pollTarget } from '@/lib/poll_plan';

/**
 * SPEC 0069 RF2/RF3 — round-robin scheduler of the trip logger, pure (no clock, no IO).
 * Every supported code is a signal with a tier; the scheduler says which refs to read next
 * and how long to wait when nothing is due. The caller reads them and reports each read
 * (its own or a pinned widget's) with `markRead`.
 */
export type TripTier = 'fast' | 'medium' | 'slow';

/** Target period per tier: fast 2 Hz, medium every 7.5 s, slow once a minute. */
export const TIER_TARGET_MS: Readonly<Record<TripTier, number>> = { fast: 500, medium: 7500, slow: 60_000 };

const TIER_RANK: Readonly<Record<TripTier, number>> = { fast: 0, medium: 1, slow: 2 };

/**
 * Signals that change within a second while driving: load, MAP, rpm, speed, timing, MAF, throttle
 * plate, trims, lambda (commanded 44, wideband 24/34) and pedal. Everything else is medium or slow.
 * SPEC 0081: fuel rate (PID 5E, VAG DID 113F) too, since trip consumption integrates it; at the
 * medium tier it was read every ~13.6 s and a third of the samples fell in overrun fuel cut.
 */
export const FAST_REFS: ReadonlySet<string> = new Set([
  'PID:04', 'PID:06', 'PID:07', 'PID:0B', 'PID:0C', 'PID:0D', 'PID:0E', 'PID:10', 'PID:11',
  'PID:24', 'PID:34', 'PID:44', 'PID:45', 'PID:47', 'PID:49', 'PID:4A', 'PID:4C', 'PID:5E',
  'DID:113F'
]);

const SLOW_VIZ = new Set(['value', 'state', 'bits']);
const SLOW_CATEGORIES = new Set(['Monitoreo OBD', 'Seguridad']);

/** Tier of a ref from the explicit fast list and its catalog entry (none = raw code = slow). */
export function tierFor(ref: string, def: { vizKind: string; category: string } | undefined): TripTier {
  if (FAST_REFS.has(ref)) return 'fast';
  if (!def || SLOW_VIZ.has(def.vizKind) || SLOW_CATEGORIES.has(def.category)) return 'slow';
  return 'medium';
}

export type TierCounts = Readonly<Record<TripTier, number>>;
export type TierPeriods = Readonly<Record<TripTier, number>>;

/** Share of the measured rate the trip may use (the rest: widgets, keep-alive, alerts). */
export const BUDGET_SHARE = 0.9;
/** Minimum share of the budget kept for the fast tier when everything does not fit. */
export const FAST_MIN_SHARE = 0.6;

/**
 * RF3: periods per tier for `rps` reads/s (SPEC 0070: signals/s, a packed request carrying several). Medium and slow get their targets if they fit next to
 * at least 60 % for fast; fast takes the rest up to its 2 Hz target; medium/slow are stretched by
 * one common factor when what is left does not cover them. Never below the targets.
 */
export function planTierPeriods(counts: TierCounts, rps: number): Record<TripTier, number> {
  const budget = Math.max(rps, 0.1) * BUDGET_SHARE;
  const fastTarget = (counts.fast * 1000) / TIER_TARGET_MS.fast;
  const restTarget = (counts.medium * 1000) / TIER_TARGET_MS.medium + (counts.slow * 1000) / TIER_TARGET_MS.slow;
  const fastShare = counts.fast === 0 ? 0 : Math.min(fastTarget, Math.max(FAST_MIN_SHARE * budget, budget - restTarget));
  const rest = budget - fastShare;
  const stretch = restTarget === 0 || rest <= 0 ? 1 : Math.max(1, restTarget / rest);
  return {
    fast: counts.fast === 0 ? TIER_TARGET_MS.fast : Math.max(TIER_TARGET_MS.fast, (counts.fast * 1000) / fastShare),
    medium: TIER_TARGET_MS.medium * stretch,
    slow: TIER_TARGET_MS.slow * stretch
  };
}

export interface SchedulerSignal {
  readonly ref: string;
  readonly tier: TripTier;
}

interface Entry extends SchedulerSignal {
  readonly order: number;
  due: number;
  skipped: boolean;
}

/** Most refs of one header read back to back. */
export const MAX_BATCH = 8;
/** SPEC 0070: most PIDs in one batch when they are packed (two full multi-PID requests). */
export const MAX_PID_BATCH = 12;

export class TripScheduler {
  private readonly entries = new Map<string, Entry>();
  private periods: Record<TripTier, number> = { ...TIER_TARGET_MS };
  /** Header of the previous batch (unit chaining). */
  private lastTarget: string | null = null;
  /** SPEC 0070: PIDs one request carries (1 = no multi-PID). */
  private packSize = 1;

  constructor(signals: readonly SchedulerSignal[]) {
    signals.forEach((s, order) => {
      if (!this.entries.has(s.ref)) this.entries.set(s.ref, { ...s, order, due: 0, skipped: false });
    });
  }

  setPeriods(periods: TierPeriods): void {
    this.periods = { ...periods };
  }

  /** SPEC 0070 RF5: PID batches are topped up to a multiple of `n` (the link's multi-PID size). */
  setPackSize(n: number): void {
    this.packSize = Math.max(1, Math.floor(n));
  }

  currentPeriods(): TierPeriods {
    return { ...this.periods };
  }

  has(ref: string): boolean {
    return this.entries.has(ref);
  }

  activeCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (!e.skipped) n++;
    return n;
  }

  /** Tier counts of the signals still scheduled (input of planTierPeriods). */
  tierCounts(): TierCounts {
    const counts = { fast: 0, medium: 0, slow: 0 };
    for (const e of this.entries.values()) if (!e.skipped) counts[e.tier]++;
    return counts;
  }

  /**
   * A read of `ref` started at `t` (the trip loop passes the start; a widget read seen through the tap
   * passes its end): next due one period later, so the rate does not drift by the latency.
   */
  markRead(ref: string, t: number): void {
    const e = this.entries.get(ref);
    if (e) e.due = t + this.periods[e.tier];
  }

  /**
   * SPEC 0071 RF4: worst lateness of a `tier` signal at `now`, in periods ((now − due) / period; 0 when
   * none is late). The background DID sweep backs off while a fast signal is a whole period late.
   */
  maxLag(now: number, tier: TripTier = 'fast'): number {
    let worst = 0;
    for (const e of this.entries.values()) {
      if (e.skipped || e.tier !== tier || e.due === 0) continue;
      worst = Math.max(worst, (now - e.due) / this.periods[tier]);
    }
    return worst;
  }

  /** The ref is not offered on this connection: never scheduled again in this trip. */
  skip(ref: string): void {
    const e = this.entries.get(ref);
    if (e) e.skipped = true;
  }

  /** A new connection: codes skipped on the previous one are scheduled again (sensor_reader re-flags them if needed). */
  unskipAll(): void {
    for (const e of this.entries.values()) e.skipped = false;
  }

  /**
   * Next batch: the most overdue signal (lateness / period; ties by tier, then input order) and the
   * other due signals on the same header, up to MAX_BATCH. For a gateway unit also the ones due
   * within half a period, so the adapter switches to that unit once per batch. Right after a unit
   * batch, another unit with a signal due within half a period goes next (unit → unit skips the
   * return to the engine's header and filter). Empty batch → wait `waitMs`.
   */
  next(now: number): { batch: string[]; waitMs: number } {
    const active = [...this.entries.values()].filter((e) => !e.skipped);
    if (active.length === 0) return { batch: [], waitMs: 1000 };
    const score = (e: Entry): number => (now - e.due) / this.periods[e.tier];
    const byPriority = (a: Entry, b: Entry): number =>
      score(b) - score(a) || TIER_RANK[a.tier] - TIER_RANK[b.tier] || a.order - b.order;
    const nearlyDue = (e: Entry): boolean => e.due - now <= this.periods[e.tier] / 2;
    const due = active.filter((e) => e.due <= now).sort(byPriority);
    const chained =
      this.lastTarget !== null && isNonEngineRef(`DID:0000@${this.lastTarget}`)
        ? active.filter((e) => isNonEngineRef(e.ref) && pollTarget(e.ref) !== this.lastTarget && nearlyDue(e)).sort(byPriority)[0]
        : undefined;
    const winner = chained ?? due[0];
    if (!winner) {
      this.lastTarget = null;
      return { batch: [], waitMs: Math.max(1, Math.min(...active.map((e) => e.due)) - now) };
    }
    const target = pollTarget(winner.ref);
    const pullAhead = isNonEngineRef(winner.ref);
    const packing = this.packSize > 1 && target === pollTarget('PID:00');
    const chosen = active
      .filter((e) => pollTarget(e.ref) === target && (e.due <= now || (pullAhead && nearlyDue(e))))
      .sort(byPriority)
      .slice(0, packing ? MAX_PID_BATCH : MAX_BATCH);
    if (packing) {
      // SPEC 0070: a packed request costs about the same with 2 or 6 PIDs, so its empty slots take
      // the PIDs due soonest (within half their period): read early, never late.
      const fill = Math.min(MAX_PID_BATCH, Math.ceil(chosen.length / this.packSize) * this.packSize);
      const taken = new Set(chosen);
      const extra = active
        .filter((e) => !taken.has(e) && pollTarget(e.ref) === target && nearlyDue(e))
        .sort((a, b) => a.due - b.due || TIER_RANK[a.tier] - TIER_RANK[b.tier] || a.order - b.order);
      chosen.push(...extra.slice(0, fill - chosen.length));
    }
    const batch = chosen.map((e) => e.ref);
    this.lastTarget = target;
    return { batch, waitMs: 0 };
  }
}

/**
 * RF3: achieved requests/s of the trip loop. Within a window it is reads / time spent reading
 * (header switches included); `closeWindow` (every re-plan) blends it 50/50 with the previous
 * value, so one window full of unit switches does not swing the plan.
 */
export class ThroughputMeter {
  private requests = 0;
  private signals = 0;
  private busyMs = 0;
  private requestRate: number | null = null;
  private signalRate: number | null = null;

  /** SPEC 0070: one bus exchange of `latencyMs` that read `signals` codes in `requests` requests (packed: 6 in 1). */
  record(latencyMs: number, signals: number = 1, requests: number = 1): void {
    this.requests += requests;
    this.signals += signals;
    this.busyMs += Math.max(1, latencyMs);
  }

  /** Ends the current window; a window without reads keeps the previous value. */
  closeWindow(): void {
    if (this.requests === 0) return;
    const blend = (prev: number | null, current: number): number => (prev === null ? current : (prev + current) / 2);
    this.requestRate = blend(this.requestRate, (this.requests * 1000) / this.busyMs);
    this.signalRate = blend(this.signalRate, (this.signals * 1000) / this.busyMs);
    this.requests = 0;
    this.signals = 0;
    this.busyMs = 0;
  }

  /** Requests per second of time spent reading. */
  rps(): number | null {
    if (this.requestRate !== null) return this.requestRate;
    return this.requests === 0 ? null : (this.requests * 1000) / this.busyMs;
  }

  /** Signals per second of time spent reading: what the tier plan budgets (SPEC 0070). */
  sps(): number | null {
    if (this.signalRate !== null) return this.signalRate;
    return this.requests === 0 ? null : (this.signals * 1000) / this.busyMs;
  }
}
