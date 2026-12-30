import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import {
  FailRunTracker,
  rawValue,
  type TripSweepStats,
  type TripChunk,
  type TripEvent,
  type TripMeta,
  type TripSample,
  type TripSignal,
  type TripStudyInfo
} from '@/lib/trip_format';
import { SPEED_REF, TripConsumption, linearValue, pickFuelRateRef } from '@/lib/trip_consumption';
import { TIER_TARGET_MS, ThroughputMeter, TripScheduler, planTierPeriods, type SignalScheduler, type TierPeriods } from '@/lib/trip_scheduler';
import { STUDY_BLOCK_REFS, STUDY_GROUP_SIZE, STUDY_MEDIUM_REFS, type StudyRecord } from '@/lib/study_plan';
import { StudyScheduler, TARGET_READS, type StudyProgress } from '@/lib/study_scheduler';
import type { BatchRead, ReadTap, ReadTapOutcome } from '@/services/sensor_reader';
import type { TripStore } from '@/services/trip_repository';

/**
 * SPEC 0069 — trip logger: a polling loop over every supported signal (round-robin by tier,
 * `lib/trip_scheduler.ts`) that records every readCode outcome seen through the read tap (its own
 * reads and the pinned widgets') into chunks written in batches. One trip id across BLE reconnects;
 * auto-stop after `idleStopMs` without a successful reading. Clock, sleep, reader and store are
 * injected (the app wires them in `services/trip_service.ts`; tests use a virtual clock).
 */
export interface TripLoggerDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** readCodeByRef in the app; must also report through the taps registered with addReadTap. */
  read(ref: string): Promise<unknown>;
  /**
   * SPEC 0070: readCodesByRef in the app (packs PIDs/DIDs; every item still goes through the taps).
   * Absent → one `read` per ref.
   */
  readBatch?(refs: readonly string[], options?: { shouldStop?: () => boolean }): Promise<BatchRead>;
  /** SPEC 0070: PIDs one request carries on the current connection (scheduler packing); absent = 1. */
  packSize?(): number;
  /** SPEC 0070: the connection's link tuning, for the trip file's `scheduler.link`. */
  linkInfo?(): Readonly<Record<string, boolean | string | null>> | null;
  hasSession(): boolean;
  addReadTap(tap: ReadTap): () => void;
  store: TripStore;
  appVersion: string;
  idleStopMs: number;
  /**
   * SPEC 0071 RF7: cumulative counters of the background DID sweep (requests, bus time held, share
   * cap); the trip records what happened since its start. Absent / null = no sweep.
   */
  sweepStats?(): { requests: number; busyMs: number; share: number } | null;
  /** Outside events (copilot toggles, ECU silent); returns the unsubscribe. */
  subscribe?(emit: (type: string, info: Record<string, unknown> | null) => void): () => void;
  /** Progress for the UI, at most once per STATUS_EVERY_MS and on start/stop. */
  onStatus?(status: TripStatus): void;
}

export interface TripStatus {
  readonly active: boolean;
  readonly tripId: number | null;
  readonly startedAt: number | null;
  readonly samples: number;
  readonly signals: number;
  readonly activeSignals: number;
  readonly rps: number | null;
  /** SPEC 0070: signals/s (a packed request reads several); what the card shows as «lect/s». */
  readonly sps?: number | null;
  readonly reconnects: number;
  readonly endReason: string | null;
  /** SPEC 0081: km integrated from PID 0D since the start (absent before the first trip). */
  readonly distanceKm?: number;
  /** SPEC 0081: litres integrated from the fuel-rate signal; null when the car offers none. */
  readonly fuelLitres?: number | null;
  /** SPEC 0082: share of the trip time the distance integral covers; null in the first minute. */
  readonly coverage?: number | null;
  /** SPEC 0083: progress of a study trip; null in a normal one. */
  readonly study?: StudyProgress | null;
}

/** SPEC 0083: what makes a trip a study trip. */
export interface TripStartOptions {
  /** Groups of unknown codes, from `planStudyGroups`; empty or absent = normal trip. */
  readonly studyGroups?: readonly (readonly string[])[];
}

/** SPEC 0082: the coverage is reported from this trip age on (before, one gap dominates it). */
export const COVERAGE_MIN_ELAPSED_MS = 60_000;

/** A chunk is written every 30 s or every 1,500 samples, whichever first (RF4). */
export const FLUSH_EVERY_MS = 30_000;
export const FLUSH_EVERY_SAMPLES = 1500;
/** The periods are re-planned from the measured rate this often (RF3). */
export const REPLAN_EVERY_MS = 15_000;
/** Assumed rate until the first measurement (car bundle 2026-12-06: ~2.8 req/s with idle gaps). */
export const INITIAL_RPS = 5;
/** Re-plan only when the measured rate moved more than this since the last plan, and log it (a `rate` event) only if a period moves more than this. */
const REPLAN_THRESHOLD = 0.2;
const STATUS_EVERY_MS = 1000;
/** Wait after a read that failed without touching the bus (no session, ECU silent). */
const BACKOFF_MS = 1000;
/** Longest idle sleep, so stop and link changes are noticed quickly. */
const MAX_IDLE_SLEEP_MS = 250;
/** Unflushed samples kept when the DB keeps failing; beyond this the oldest chunk is dropped. */
const MAX_PENDING_SAMPLES = 20_000;

/**
 * Failures that never reached the bus: no latency to measure. The meter times the loop's own reads
 * with the injected clock (widget reads share the queue, so their cost shows up as latency).
 */
const OFF_BUS = new Set(['BatchStoppedError', 'NoActiveSessionError', 'EcuSilentError', 'CodeNotSupportedError', 'AdapterUnsupportedError', 'ConnectionError']);
/** The code is not offered on this connection: skipped for the rest of the trip. */
const NOT_OFFERED = new Set(['CodeNotSupportedError', 'AdapterUnsupportedError']);

const reasonName = (reason: string): string => reason.split(':')[0];
const errorName = (error: unknown): string => (error instanceof Error ? error.name : typeof error);
const changed = (a: TierPeriods, b: TierPeriods): boolean =>
  (Object.keys(a) as (keyof TierPeriods)[]).some((k) => Math.abs(a[k] - b[k]) / b[k] > REPLAN_THRESHOLD);
const round2 = (n: number | null): number | null => (n === null ? null : Math.round(n * 100) / 100);
const roundPeriods = (p: TierPeriods): TierPeriods => ({ fast: Math.round(p.fast), medium: Math.round(p.medium), slow: Math.round(p.slow) });

export class TripLogger {
  private tripId: number | null = null;
  private startedAt = 0;
  /** SPEC 0082: set when the trip finishes, so the final status keeps its coverage. */
  private endedAt: number | null = null;
  private signals: TripSignal[] = [];
  private index = new Map<string, number>();
  private skippedRefs = new Set<string>();
  /** SPEC 0081: speed and fuel-rate integrals, fed from the read tap. */
  private consumption = new TripConsumption(null);
  private fuelRef: string | null = null;
  private criticalRefs: string[] = [];
  /** The scheduler in use: `tiers` in a normal trip, `study` in a study trip (SPEC 0083). */
  private scheduler: SignalScheduler = new TripScheduler([]);
  private tiers: TripScheduler | null = null;
  private study: StudyScheduler | null = null;
  /** Study groups already logged as a `study_group` event. */
  private loggedGroups = 0;
  private readonly meter = new ThroughputMeter();
  private readonly fails = new FailRunTracker();
  private samples: TripSample[] = [];
  private events: TripEvent[] = [];
  private seq = 0;
  private totalSamples = 0;
  private reconnects = 0;
  /** Rate the current periods were planned for (null = the initial assumption). */
  private plannedRps: number | null = null;
  private lastOkAt = 0;
  private lastFlushAt = 0;
  private lastStatusAt = 0;
  private stopRequested = false;
  private endReason: string | null = null;
  private running = false;
  private started = false;
  private cleanups: (() => void)[] = [];
  /** SPEC 0071: sweep counters when the trip started. */
  private sweepBase: { requests: number; busyMs: number } | null = null;
  private flushChain: Promise<void> = Promise.resolve();
  /** Resolves on stop: a read or sleep in flight is not waited for (a hung read never blocks the stop). */
  private stopSignal: Promise<void> = Promise.resolve();
  private signalStop: () => void = () => undefined;
  /** Resolves when the trip is finished and written (user stop or auto-stop). */
  finished: Promise<void> = Promise.resolve();

  constructor(private readonly deps: TripLoggerDeps) {}

  isActive(): boolean {
    return this.running;
  }

  status(): TripStatus {
    return {
      active: this.running,
      tripId: this.tripId,
      startedAt: this.tripId === null ? null : this.startedAt,
      samples: this.totalSamples,
      signals: this.signals.length,
      activeSignals: this.scheduler.activeCount(),
      rps: this.meter.rps(),
      sps: this.meter.sps(),
      reconnects: this.reconnects,
      endReason: this.endReason,
      study: this.study?.progress() ?? null,
      ...this.consumptionStatus()
    };
  }

  private consumptionStatus(): Pick<TripStatus, 'distanceKm' | 'fuelLitres' | 'coverage'> {
    const { distanceKm, fuelLitres, coveredMs } = this.consumption.snapshot();
    const elapsed = (this.endedAt ?? this.deps.now()) - this.startedAt;
    const coverage = this.tripId === null || elapsed < COVERAGE_MIN_ELAPSED_MS ? null : Math.min(1, coveredMs / elapsed);
    return { distanceKm, fuelLitres, coverage };
  }

  /** Creates the trip and starts the loop. One instance per trip. @throws without signals or when already started. */
  async start(signals: readonly TripSignal[], options: TripStartOptions = {}): Promise<number> {
    if (this.started) throw new Error('a TripLogger logs one trip; create a new one');
    this.started = true;
    if (signals.length === 0) throw new Error('no signals to log');
    this.signals = [...signals];
    this.index = new Map(signals.map((s, i) => [s.ref, i]));
    this.skippedRefs = new Set();
    this.fuelRef = pickFuelRateRef(signals.map((s) => s.ref));
    this.consumption = new TripConsumption(this.fuelRef);
    this.startedAt = this.deps.now();
    // SPEC 0082: first due times count from the trip start; speed and fuel rate are read first.
    const critical = [SPEED_REF, this.fuelRef].filter((ref): ref is string => ref !== null && this.index.has(ref));
    this.scheduler = this.createScheduler(signals, critical, options.studyGroups ?? []);
    this.criticalRefs = critical;
    const base = this.readSweepStats();
    this.sweepBase = base ? { requests: base.requests, busyMs: base.busyMs } : null;
    this.tripId = await this.deps.store.createTrip(this.meta(null, null));
    this.running = true;
    this.stopRequested = false;
    this.stopSignal = new Promise((resolve) => {
      this.signalStop = resolve;
    });
    this.endReason = null;
    this.lastOkAt = this.startedAt;
    this.lastFlushAt = this.startedAt;
    this.event('start', null, { signals: signals.length, periodsMs: roundPeriods(this.scheduler.currentPeriods()) });
    this.logStudyGroup();
    this.cleanups = [this.deps.addReadTap(this.onTap)];
    if (this.deps.subscribe) this.cleanups.push(this.deps.subscribe((type, info) => this.event(type, null, info)));
    logInfo('trip_logger', 'trip started', { tripId: this.tripId, signals: signals.length });
    this.finished = this.run();
    this.publishStatus(true);
    return this.tripId;
  }

  private createScheduler(signals: readonly TripSignal[], critical: string[], studyGroups: readonly (readonly string[])[]): SignalScheduler {
    if (studyGroups.length > 0) {
      const offered = (refs: readonly string[]): string[] => refs.filter((ref) => this.index.has(ref));
      this.study = new StudyScheduler({ startAt: this.startedAt, critical, block: offered(STUDY_BLOCK_REFS), medium: offered(STUDY_MEDIUM_REFS), groups: studyGroups });
      return this.study;
    }
    this.tiers = new TripScheduler(
      signals.map((s) => ({ ref: s.ref, tier: s.tier })),
      { startAt: this.startedAt, critical }
    );
    this.tiers.setPeriods(planTierPeriods(this.tiers.tierCounts(), INITIAL_RPS));
    return this.tiers;
  }

  /** SPEC 0083: true while a study trip runs (the background sweep stays off the bus). */
  isStudying(): boolean {
    return this.running && this.study !== null;
  }

  /** SPEC 0083: reads and changes per code of this trip; null in a normal trip. */
  studyRecord(): StudyRecord | null {
    return this.study?.record() ?? null;
  }

  /** SPEC 0083 RF3: a `study_group` event when the scheduler has moved to another group. */
  private logStudyGroup(): void {
    const groups = this.study?.groups() ?? [];
    if (groups.length === this.loggedGroups) return;
    this.loggedGroups = groups.length;
    this.event('study_group', null, { group: groups.length, refs: groups[groups.length - 1].refs });
  }

  private studyInfo(): TripStudyInfo | null {
    return this.study ? { groupSize: STUDY_GROUP_SIZE, targetReads: TARGET_READS, groups: this.study.groups() } : null;
  }

  /** Stops the loop, writes what is left and closes the trip. Idempotent; resolves when written. */
  stop(reason: string = 'user'): Promise<void> {
    if (this.running && !this.stopRequested) {
      this.stopRequested = true;
      this.endReason = reason;
      this.signalStop();
    }
    return this.finished;
  }

  private meta(endedAt: number | null, endReason: string | null): TripMeta {
    return {
      startedAt: this.startedAt,
      endedAt,
      endReason,
      appVersion: this.deps.appVersion,
      signals: this.signals,
      scheduler: {
        targetsMs: TIER_TARGET_MS,
        periodsMs: roundPeriods(this.scheduler.currentPeriods()),
        rps: round2(this.meter.rps()),
        sps: round2(this.meter.sps()),
        link: this.linkInfo(),
        sweep: this.sweepInfo(),
        critical: this.criticalRefs.length > 0 ? { refs: this.criticalRefs, periodMs: this.scheduler.criticalPeriod() } : null,
        study: this.studyInfo()
      }
    };
  }

  /** SPEC 0071: bus time the background sweep has held so far (0 without one). */
  private sweepBusy(): number {
    return this.readSweepStats()?.busyMs ?? 0;
  }

  /**
   * SPEC 0071 RF4: time of the trip's own read since `started`, without the sweep bursts it waited
   * for (they are not link latency; counting them would stretch the periods and leave the bus idle).
   * Never below a quarter of the elapsed time (a burst that began before the read is over-counted).
   */
  private ownTime(started: number, sweep0: number): number {
    const elapsed = this.deps.now() - started;
    return Math.max(elapsed - (this.sweepBusy() - sweep0), elapsed / 4);
  }

  private readSweepStats(): { requests: number; busyMs: number; share: number } | null {
    try {
      return this.deps.sweepStats?.() ?? null;
    } catch {
      return null;
    }
  }

  /** SPEC 0071 RF7: the sweep's requests and bus time since this trip started (null when it sent none). */
  private sweepInfo(): TripSweepStats | null {
    const now = this.readSweepStats();
    if (now === null) return null;
    const requests = now.requests - (this.sweepBase?.requests ?? 0);
    const busyMs = now.busyMs - (this.sweepBase?.busyMs ?? 0);
    if (requests <= 0) return null;
    return { share: now.share, requests, busyMs: Math.round(busyMs), rps: busyMs > 0 ? round2((requests * 1000) / busyMs) : null };
  }

  /**
   * SPEC 0071 RF4: the fast tier's current period and its worst lateness (in periods), for the
   * background sweep's starvation guard. Null when not logging.
   */
  fastLag(): { periodMs: number; lag: number } | null {
    if (!this.running || this.stopRequested) return null;
    return { periodMs: this.scheduler.currentPeriods().fast, lag: this.scheduler.maxLag(this.deps.now(), 'fast') };
  }

  private linkInfo(): Readonly<Record<string, boolean | string | null>> | null {
    try {
      return this.deps.linkInfo?.() ?? null;
    } catch {
      return null;
    }
  }

  private rel(): number {
    return this.deps.now() - this.startedAt;
  }

  private event(type: string, sig: number | null, info: Record<string, unknown> | null): void {
    this.events.push([this.rel(), type, sig, info]);
  }

  /**
   * PID discovery only reads the support bitmaps, so a PID starts with the length its formula reads;
   * the answers tell the real one (PID 14: two bytes, the formula reads one). Saved with the next flush.
   */
  private noteAnswerLength(sig: number, length: number): void {
    const signal = this.signals[sig];
    if (length > (signal.bytes ?? 0)) this.signals[sig] = { ...signal, bytes: length };
  }

  /** Every readCode outcome, from the trip loop or a widget (RF1). */
  private readonly onTap = (key: string, outcome: ReadTapOutcome): void => {
    const sig = this.index.get(key);
    if (sig === undefined || !this.running || this.stopRequested) return;
    const now = this.deps.now();
    this.scheduler.markRead(key, now - outcome.latencyMs);
    if (outcome.ok) {
      const raw = rawValue(outcome.raw);
      this.noteAnswerLength(sig, outcome.raw.length);
      this.samples.push([sig, now - this.startedAt, raw]);
      this.scheduler.observe(key, true, raw);
      this.totalSamples++;
      if (key === SPEED_REF || key === this.fuelRef) {
        const value = linearValue(this.signals[sig].decode, outcome.raw);
        if (value !== null) this.consumption.add(key, now, value);
      }
      this.fails.success(sig);
      this.lastOkAt = now;
      return;
    }
    const name = reasonName(outcome.reason);
    if (NOT_OFFERED.has(name)) {
      if (!this.skippedRefs.has(key)) {
        this.skippedRefs.add(key);
        this.scheduler.skip(key);
        this.event('skip', sig, { r: outcome.reason });
      }
      return;
    }
    // Ignition off or link lost says nothing about the code itself.
    if (!OFF_BUS.has(name)) this.scheduler.observe(key, false, null);
    const merged =
      outcome.rawHex !== undefined
        ? this.fails.fail(sig, now - this.startedAt, outcome.reason, 'decode_fail', { raw: outcome.rawHex })
        : this.fails.fail(sig, now - this.startedAt, outcome.reason);
    if (merged) this.events.push(merged);
  };

  private async run(): Promise<void> {
    try {
      await this.loop();
    } catch (error) {
      logWarn('trip_logger', 'trip loop failed', errorMeta(error));
      this.endReason = this.endReason ?? 'error';
    }
    await this.finish();
  }

  private async loop(): Promise<void> {
    let linked = this.deps.hasSession();
    let lastReplan = this.deps.now();
    while (!this.stopRequested) {
      const now = this.deps.now();
      if (now - this.lastOkAt >= this.deps.idleStopMs) {
        this.endReason = 'idle';
        logInfo('trip_logger', 'trip auto-stopped: no data', { idleMs: now - this.lastOkAt });
        return;
      }
      if (now - this.lastFlushAt >= FLUSH_EVERY_MS || this.samples.length >= FLUSH_EVERY_SAMPLES) this.flush();
      this.publishStatus(false);
      const hasSession = this.deps.hasSession();
      if (hasSession !== linked) {
        linked = hasSession;
        if (hasSession) {
          this.reconnects++;
          // sensor_reader's «unsupported» flags are per connection: give skipped codes another chance.
          const revived = this.skippedRefs.size;
          this.skippedRefs.clear();
          this.scheduler.unskipAll();
          this.event('reconnect', null, revived > 0 ? { unskipped: revived } : null);
        } else {
          this.event('link_lost', null, null);
        }
      }
      if (!hasSession) {
        await this.pause(BACKOFF_MS);
        continue;
      }
      if (now - lastReplan >= REPLAN_EVERY_MS) {
        lastReplan = now;
        this.replan();
      }
      this.scheduler.setPackSize(this.packSize());
      const { batch, waitMs } = this.scheduler.next(now);
      this.logStudyGroup();
      if (batch.length === 0) {
        await this.pause(Math.min(waitMs, MAX_IDLE_SLEEP_MS));
        continue;
      }
      if (this.deps.readBatch) {
        if ((await this.readBatch(batch)) === 'stopped') return;
        continue;
      }
      for (const ref of batch) {
        if (this.stopRequested) return;
        const started = this.deps.now();
        const sweep0 = this.sweepBusy();
        this.scheduler.markRead(ref, started);
        try {
          const read = this.deps.read(ref).then(() => true);
          read.catch(() => undefined); // if stop wins the race, a later rejection is not «unhandled»
          const answered = await Promise.race([read, this.stopSignal.then(() => false)]);
          if (!answered) return;
          this.meter.record(this.ownTime(started, sweep0));
        } catch (error) {
          const name = errorName(error);
          if (!OFF_BUS.has(name)) this.meter.record(this.ownTime(started, sweep0)); // NRC, NO DATA, timeout: the bus answered
          if (name === 'NoActiveSessionError' || name === 'ConnectionError' || name === 'EcuSilentError') {
            await this.pause(BACKOFF_MS);
            break;
          }
        }
      }
    }
  }

  private packSize(): number {
    try {
      return this.deps.packSize?.() ?? 1;
    } catch {
      return 1;
    }
  }

  /**
   * SPEC 0070: one batch through readBatch (packed requests). The meter records the requests and the
   * signals that reached the bus over the batch's time; the outcomes themselves arrive through the tap.
   */
  private async readBatch(batch: readonly string[]): Promise<'stopped' | 'done'> {
    const readBatch = this.deps.readBatch as NonNullable<TripLoggerDeps['readBatch']>;
    const started = this.deps.now();
    const sweep0 = this.sweepBusy();
    for (const ref of batch) this.scheduler.markRead(ref, started);
    let result: BatchRead;
    try {
      const read = readBatch(batch, { shouldStop: () => this.stopRequested });
      read.catch(() => undefined); // if stop wins the race, a later rejection is not «unhandled»
      const answered = await Promise.race([read, this.stopSignal.then(() => null)]);
      if (answered === null) return 'stopped';
      result = answered;
    } catch (error) {
      logWarn('trip_logger', 'batch read failed', errorMeta(error));
      await this.pause(BACKOFF_MS);
      return 'done';
    }
    const errors = result.items.flatMap((item) => ('error' in item ? [errorName(item.error)] : []));
    const onBus = result.items.length - errors.filter((name) => OFF_BUS.has(name)).length;
    if (result.requests > 0) this.meter.record(this.ownTime(started, sweep0), onBus, result.requests);
    if (errors.some((name) => name === 'NoActiveSessionError' || name === 'ConnectionError' || name === 'EcuSilentError')) {
      await this.pause(BACKOFF_MS);
    }
    return 'done';
  }

  /** Sleeps, or returns at once when the trip is stopped. */
  private pause(ms: number): Promise<void> {
    return Promise.race([this.deps.sleep(ms), this.stopSignal]);
  }

  /** RF3: re-plans the tier periods from the measured rate; a real change is a `rate` event. */
  private replan(): void {
    this.meter.closeWindow();
    const tiers = this.tiers;
    if (tiers === null) return; // SPEC 0083: a study trip has fixed periods
    // SPEC 0070: the plan budgets signals/s (a packed request reads several); equals requests/s without packing.
    const rps = this.meter.sps();
    if (rps === null) return;
    if (this.plannedRps !== null && Math.abs(rps - this.plannedRps) / this.plannedRps <= REPLAN_THRESHOLD) return;
    const next = planTierPeriods(tiers.tierCounts(), rps);
    this.plannedRps = rps;
    if (!changed(next, tiers.currentPeriods())) return;
    tiers.setPeriods(next);
    this.event('rate', null, { rps: round2(this.meter.rps()), sps: round2(rps), periodsMs: roundPeriods(next), ...(this.criticalRefs.length > 0 ? { criticalMs: Math.round(next.critical) } : {}) });
  }

  /** Swaps the buffers and writes them as one chunk; writes are serialised, a failure keeps the data. */
  private flush(): Promise<void> {
    this.lastFlushAt = this.deps.now();
    if (this.samples.length === 0 && this.events.length === 0) return this.flushChain;
    const chunk: TripChunk = { s: this.samples, e: this.events };
    this.samples = [];
    this.events = [];
    this.fails.closeAll();
    const tripId = this.tripId;
    if (tripId === null) return this.flushChain;
    const seq = this.seq++;
    const meta = this.meta(null, null);
    this.flushChain = this.flushChain.then(() =>
      this.deps.store.appendChunk(tripId, seq, chunk, meta).catch((error: unknown) => {
        logWarn('trip_logger', 'trip chunk write failed', { tripId, seq, samples: chunk.s.length, ...errorMeta(error) });
        if (this.samples.length + chunk.s.length <= MAX_PENDING_SAMPLES) {
          this.samples = [...chunk.s, ...this.samples];
          this.events = [...chunk.e, ...this.events];
        }
      })
    );
    return this.flushChain;
  }

  private async finish(): Promise<void> {
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    const endedAt = this.deps.now();
    this.endedAt = endedAt;
    this.endReason = this.endReason ?? 'user';
    this.event('stop', null, { reason: this.endReason });
    await this.flush();
    if (this.samples.length > 0 || this.events.length > 0) await this.flush(); // one retry of a failed write
    const tripId = this.tripId;
    if (tripId !== null) {
      await this.deps.store
        .finishTrip(tripId, this.meta(endedAt, this.endReason))
        .catch((error: unknown) => logWarn('trip_logger', 'trip finish write failed', { tripId, ...errorMeta(error) }));
    }
    this.running = false;
    logInfo('trip_logger', 'trip stopped', { tripId, reason: this.endReason, samples: this.totalSamples, reconnects: this.reconnects });
    this.publishStatus(true);
  }

  private publishStatus(force: boolean): void {
    const now = this.deps.now();
    if (!force && now - this.lastStatusAt < STATUS_EVERY_MS) return;
    this.lastStatusAt = now;
    try {
      this.deps.onStatus?.(this.status());
    } catch {
      /* the UI never breaks the trip */
    }
  }
}
