jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { TripLogger, FLUSH_EVERY_MS, type TripLoggerDeps } from './trip_logger';
import { createMemoryTripStore } from './trip_repository';
import type { ReadTap } from './sensor_reader';
import type { TripSignal } from '@/lib/trip_format';
import { decodeTripFile, encodeTripFile } from '@/lib/trip_format';

const signal = (ref: string, tier: TripSignal['tier']): TripSignal => ({ ref, name: null, unit: null, decode: null, valid: null, display: null, tier, bytes: 1 });
const SIGNALS = [signal('PID:0C', 'fast'), signal('PID:0D', 'fast'), signal('PID:05', 'medium'), signal('DID:2203@714', 'slow')];

class NamedError extends Error {
  constructor(name: string) {
    super(name);
    this.name = name;
  }
}

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Virtual clock + fake bus. `read` advances the clock by the latency and calls the taps like readCode does. */
function harness(opts: { idleStopMs?: number; failRefs?: Record<string, string>; clockStart?: number; latencyMs?: number; answers?: Record<string, number[]> } = {}) {
  let clock = opts.clockStart ?? 1_000_000;
  let session = true;
  let silent = false;
  const taps = new Set<ReadTap>();
  const reads: string[] = [];
  const readLog: [string, number][] = [];
  const store = createMemoryTripStore();
  const emit = (key: string, ok: boolean, latencyMs: number, reason = ''): void => {
    for (const tap of taps) tap(key, ok ? { ok: true, raw: opts.answers?.[key] ?? [0x12], latencyMs } : { ok: false, reason, latencyMs, error: new NamedError(reason) });
  };
  const deps: TripLoggerDeps = {
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
      await tick();
    },
    read: async (ref) => {
      await tick(); // a real read always yields to the event loop
      if (!session) throw new NamedError('NoActiveSessionError');
      reads.push(ref);
      readLog.push([ref, clock]);
      const fail = opts.failRefs?.[ref] ?? (silent ? 'EcuSilentError' : undefined);
      const latency = fail === 'EcuSilentError' || fail === 'CodeNotSupportedError' ? 0 : (opts.latencyMs ?? 100);
      clock += latency;
      emit(ref, fail === undefined, latency, fail);
      if (fail) throw new NamedError(fail);
    },
    hasSession: () => session,
    addReadTap: (tap) => {
      taps.add(tap);
      return () => taps.delete(tap);
    },
    store,
    appVersion: '0.1.0',
    idleStopMs: opts.idleStopMs ?? 5 * 60_000
  };
  return {
    deps,
    store,
    reads,
    readLog,
    taps,
    widgetRead: (ref: string) => {
      clock += 100;
      emit(ref, true, 100);
    },
    advance: (ms: number) => {
      clock += ms;
    },
    setSession: (on: boolean) => {
      session = on;
    },
    setSilent: (on: boolean) => {
      silent = on;
    },
    clock: () => clock
  };
}

/** Lets the loop run until the virtual clock passes `untilMs` from now. */
async function runFor(h: ReturnType<typeof harness>, untilMs: number): Promise<void> {
  const end = h.clock() + untilMs;
  while (h.clock() < end) await new Promise((r) => setImmediate(r));
}

describe('TripLogger (SPEC 0069)', () => {
  it('logs every signal, writes in chunks (no write per sample) and stops cleanly', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    const id = await logger.start(SIGNALS);
    await runFor(h, 120_000);
    await logger.stop();
    const trip = await h.store.loadTrip(id);
    expect(trip?.summary.endReason).toBe('user');
    const samples = trip?.chunks.reduce((n, c) => n + c.s.length, 0) ?? 0;
    expect(samples).toBeGreaterThan(200);
    // one write per FLUSH_EVERY_MS at most (+ create, final flush, finish)
    expect(h.store.writes).toBeLessThanOrEqual(Math.ceil(120_000 / FLUSH_EVERY_MS) + 4);
    expect(new Set(h.reads)).toEqual(new Set(SIGNALS.map((s) => s.ref)));
    // after stop: no tap, no more reads, no more writes
    const writes = h.store.writes;
    const readCount = h.reads.length;
    expect(h.taps.size).toBe(0);
    await runFor(h, 0);
    await new Promise((r) => setImmediate(r));
    expect(h.store.writes).toBe(writes);
    expect(h.reads.length).toBe(readCount);
    expect(logger.isActive()).toBe(false);
  });

  it('records the length of the answer, not the one the signal started with', async () => {
    // PID discovery reads no value, so PID 14 starts with the formula's 1 byte and answers two.
    const signals = [{ ...signal('PID:14', 'fast'), bytes: 1 }, { ...signal('PID:15', 'fast'), bytes: null }, signal('PID:05', 'fast')];
    const h = harness({ answers: { 'PID:14': [0x00, 0x80], 'PID:15': [0x00, 0xff] } });
    const logger = new TripLogger(h.deps);
    const id = await logger.start(signals);
    await runFor(h, 10_000);
    await logger.stop();
    const trip = await h.store.loadTrip(id);
    expect(trip?.meta.signals.map((s) => [s.ref, s.bytes])).toEqual([['PID:14', 2], ['PID:15', 2], ['PID:05', 1]]);
    expect(signals.map((s) => s.bytes)).toEqual([1, null, 1]); // the caller's signals stay as they were
  });

  it('keeps one trip id across a reconnect and records link_lost + reconnect', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    const id = await logger.start(SIGNALS);
    await runFor(h, 10_000);
    h.setSession(false);
    await runFor(h, 30_000);
    h.setSession(true);
    await runFor(h, 10_000);
    await logger.stop();
    const trips = await h.store.listTrips();
    expect(trips).toHaveLength(1);
    const trip = await h.store.loadTrip(id);
    const types = trip?.chunks.flatMap((c) => c.e.map((e) => e[1])) ?? [];
    expect(types).toEqual(expect.arrayContaining(['start', 'link_lost', 'reconnect', 'stop']));
    expect(logger.status().reconnects).toBe(1);
  });

  it('auto-stops after the idle period without a successful reading (ignition off)', async () => {
    const h = harness({ idleStopMs: 60_000 });
    const logger = new TripLogger(h.deps);
    const id = await logger.start(SIGNALS);
    await runFor(h, 5_000);
    h.setSilent(true);
    await logger.finished;
    const trip = await h.store.loadTrip(id);
    expect(trip?.summary.endReason).toBe('idle');
    expect(trip?.meta.endedAt).toBeGreaterThanOrEqual(1_000_000 + 65_000);
    // the silent ECU fails fast: the loop sleeps instead of spinning
    expect(h.reads.length).toBeLessThan(400);
  });

  it('records a widget read through the tap and the scheduler does not read that ref again right away', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    await logger.start([signal('DID:2203@714', 'slow'), signal('PID:05', 'medium')]);
    await runFor(h, 1_000); // first pass reads both
    const before = h.reads.filter((r) => r === 'DID:2203@714').length;
    h.widgetRead('DID:2203@714');
    await runFor(h, 30_000);
    expect(h.reads.filter((r) => r === 'DID:2203@714').length).toBe(before);
    await logger.stop();
    expect(logger.status().samples).toBeGreaterThan(before);
  });

  it('skips a code the ECU does not offer and merges repeated failures into one event', async () => {
    const h = harness({ failRefs: { 'PID:0D': 'CodeNotSupportedError', 'PID:05': 'Elm327Error:NO DATA' } });
    const logger = new TripLogger(h.deps);
    const id = await logger.start(SIGNALS);
    await runFor(h, 60_000);
    await logger.stop();
    expect(h.reads.filter((r) => r === 'PID:0D')).toHaveLength(1);
    const trip = await h.store.loadTrip(id);
    if (!trip) throw new Error('no trip');
    const file = encodeTripFile(trip.meta, trip.chunks, id);
    const events = file.events.filter((e) => e[2] === 1 || e[2] === 2);
    expect(events.filter((e) => e[1] === 'skip')).toHaveLength(1);
    expect(file.stats[2].fail).toBeGreaterThanOrEqual(8);
    expect(file.stats[2].n).toBe(0);
    expect(decodeTripFile(file).samples[0].length).toBe(file.stats[0].n);
  });

  it('gives skipped codes another chance after a reconnect (the unsupported flag is per connection)', async () => {
    const h = harness({ failRefs: { 'PID:0D': 'CodeNotSupportedError' } });
    const logger = new TripLogger(h.deps);
    await logger.start(SIGNALS);
    await runFor(h, 10_000);
    expect(h.reads.filter((r) => r === 'PID:0D')).toHaveLength(1);
    h.setSession(false);
    await runFor(h, 5_000);
    h.setSession(true);
    await runFor(h, 10_000);
    await logger.stop();
    expect(h.reads.filter((r) => r === 'PID:0D')).toHaveLength(2);
  });

  it('refuses to start without signals and twice (one instance per trip)', async () => {
    const h = harness();
    await expect(new TripLogger(h.deps).start([])).rejects.toThrow();
    const logger = new TripLogger(h.deps);
    await logger.start(SIGNALS);
    await expect(logger.start(SIGNALS)).rejects.toThrow();
    await logger.stop();
    await logger.stop(); // idempotent
    await expect(logger.start(SIGNALS)).rejects.toThrow();
  });

  it('SPEC 0070: reads batches through readBatch, measures signals/s apart from requests/s and writes both with the link tuning', async () => {
    const h = harness();
    const batches: string[][] = [];
    const deps: TripLoggerDeps = {
      ...h.deps,
      packSize: () => 6,
      linkInfo: () => ({ physicalObd: true, countHint: true, multiPid: true, multiDid: null }),
      readBatch: async (refs) => {
        await tick();
        batches.push([...refs]);
        const pids = refs.filter((r) => r.startsWith('PID:'));
        const requests = Math.ceil(pids.length / 6) + (refs.length - pids.length);
        h.advance(120 * requests); // one packed request costs like a single one
        for (const ref of refs) for (const tap of h.taps) tap(ref, { ok: true, raw: [0x12], latencyMs: 120 });
        return { items: refs.map((ref) => ({ ref, value: { did: ref, value: 1, unit: '', withinRange: true, range: [0, 1] as [number, number] } })), requests };
      }
    };
    const logger = new TripLogger(deps);
    const id = await logger.start(SIGNALS);
    await runFor(h, 60_000);
    await logger.stop();
    expect(h.reads).toEqual([]); // the per-ref path is not used
    expect(batches.some((b) => b.includes('PID:0C') && b.includes('PID:0D'))).toBe(true);
    const trip = await h.store.loadTrip(id);
    const file = encodeTripFile(trip!.meta, trip!.chunks, id);
    expect(file.scheduler.link).toEqual({ physicalObd: true, countHint: true, multiPid: true, multiDid: null });
    expect(file.scheduler.sps).toBeGreaterThan(file.scheduler.rps as number);
    expect(logger.status().sps).toBeGreaterThan(logger.status().rps as number);
  });

  it('SPEC 0081: integrates km from PID 0D and litres from DID 113F into the status', async () => {
    const h = harness();
    const linear = (bytes: number, div: number) => ({ type: 'BYTES_LINEAR', bytes, mul: 1, div, offset: 0 });
    const signals: TripSignal[] = [
      { ...signal('PID:0D', 'fast'), decode: linear(1, 1) },
      { ...signal('DID:113F', 'fast'), decode: linear(2, 100), bytes: 2 },
      { ...signal('PID:5E', 'fast'), decode: linear(2, 20), bytes: 2 }
    ];
    const logger = new TripLogger(h.deps);
    await logger.start(signals);
    // Synchronous block: the loop cannot interleave its own reads.
    for (let i = 0; i < 10; i++) {
      h.advance(1000);
      for (const tap of h.taps) {
        tap('PID:0D', { ok: true, raw: [72], latencyMs: 0 });
        tap('DID:113F', { ok: true, raw: [0x01, 0xf4], latencyMs: 0 }); // 5 L/h
        tap('PID:5E', { ok: true, raw: [0xff, 0xff], latencyMs: 0 }); // ignored: 113F is preferred
      }
    }
    const status = logger.status();
    expect(status.distanceKm).toBeCloseTo((72 * 9) / 3600, 9);
    expect(status.fuelLitres).toBeCloseTo((5 * 9) / 3600, 9);
    await logger.stop();
  });

  it('SPEC 0081: without a fuel-rate signal fuelLitres is null', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    await logger.start(SIGNALS);
    expect(logger.status()).toMatchObject({ distanceKm: 0, fuelLitres: null });
    await logger.stop();
  });

  it('SPEC 0082 AC3: with an epoch clock and 400 never-read slow signals, speed and fuel rate are read at once and every <= 10 s', async () => {
    const t0 = 1_797_760_651_000;
    const h = harness({ clockStart: t0, latencyMs: 700 });
    const slow = Array.from({ length: 400 }, (_, i) => signal(`DID:${(0x1200 + i).toString(16).toUpperCase()}`, 'slow'));
    const logger = new TripLogger(h.deps);
    await logger.start([signal('PID:0D', 'fast'), signal('DID:113F', 'fast'), signal('PID:0C', 'fast'), ...slow]);
    await runFor(h, 300_000);
    await logger.stop();
    for (const ref of ['PID:0D', 'DID:113F']) {
      const times = h.readLog.filter(([r]) => r === ref).map(([, t]) => t - t0);
      expect(times[0]).toBeLessThan(10_000);
      const gaps = times.slice(1).map((t, i) => t - times[i]);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(10_000);
    }
  });

  it('SPEC 0082: the trip meta records the critical refs and their period; the status carries the coverage', async () => {
    const h = harness();
    const speed = { ...signal('PID:0D', 'fast'), decode: { type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 1, offset: 0 } };
    const logger = new TripLogger(h.deps);
    const id = await logger.start([signal('PID:0C', 'fast'), speed, signal('PID:05', 'medium')]);
    expect(logger.status().coverage).toBeNull(); // under a minute
    await runFor(h, 90_000);
    const coverage = logger.status().coverage;
    expect(coverage).toBeGreaterThan(0.9);
    expect(coverage).toBeLessThanOrEqual(1);
    await logger.stop();
    const trip = await h.store.loadTrip(id);
    expect(trip?.meta.scheduler.critical?.refs).toEqual(['PID:0D']);
    expect(trip?.meta.scheduler.critical?.periodMs).toBeGreaterThanOrEqual(2000);
    expect(logger.status().coverage).toBeGreaterThan(0.9); // frozen at the end of the trip
  });
});

describe('TripLogger study trip (SPEC 0083 AC5)', () => {
  const STUDY_SIGNALS = [signal('PID:0C', 'fast'), signal('PID:0D', 'fast'), signal('PID:0B', 'fast'), signal('PID:05', 'medium'), signal('DID:1200', 'slow'), signal('DID:1201', 'slow'), signal('DID:2200@714', 'slow')];
  const studyGroups = [['DID:1200', 'DID:1201'], ['DID:2200@714']];

  it('reads the groups in turn, logs each one and writes them in the file', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    const id = await logger.start(STUDY_SIGNALS, { studyGroups });
    expect(logger.isStudying()).toBe(true);
    expect(logger.status().study).toEqual({ group: 1, studied: 0, remaining: 3 });
    await runFor(h, 60_000);
    await logger.stop();
    expect(logger.isStudying()).toBe(false);
    const stored = (await h.store.loadTrip(id))!;
    const file = encodeTripFile(stored.meta, stored.chunks, id);
    const groups = file.events.filter(([, type]) => type === 'study_group').map(([, , , info]) => info);
    expect(groups.slice(0, 2)).toEqual([
      { group: 1, refs: ['DID:1200', 'DID:1201'] },
      { group: 2, refs: ['DID:2200@714'] }
    ]);
    const study = file.scheduler.study!;
    expect(study).toMatchObject({ groupSize: 12, targetReads: 40 });
    expect(study.groups).toHaveLength(groups.length);
    expect(study.groups[1].startMs).toBe(study.groups[0].endMs);
    expect(study.groups[study.groups.length - 1].endMs).toBeNull();
    expect(file.events.some(([, type]) => type === 'rate')).toBe(false);
    expect(logger.studyRecord()!['DID:1200'].n).toBe(file.stats[4].n);
    expect(file.stats[4].n).toBeGreaterThanOrEqual(40);
  });

  it('a normal trip has no study data', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    const id = await logger.start(SIGNALS, { studyGroups: [] });
    await runFor(h, 5_000);
    await logger.stop();
    expect(logger.isStudying()).toBe(false);
    expect(logger.studyRecord()).toBeNull();
    expect((await h.store.loadTrip(id))!.meta.scheduler.study).toBeNull();
  });

  it('ignition off does not drop the codes of the group', async () => {
    const h = harness();
    const logger = new TripLogger(h.deps);
    await logger.start(STUDY_SIGNALS, { studyGroups });
    await runFor(h, 3_000);
    h.setSilent(true);
    await runFor(h, 60_000);
    expect(logger.status().study!.remaining).toBe(3);
    h.setSilent(false);
    await runFor(h, 20_000);
    expect(logger.studyRecord()!['DID:1200'].n).toBeGreaterThan(5);
    await logger.stop();
  });

  it('a code that keeps failing is dropped and the next group starts', async () => {
    const h = harness({ failRefs: { 'DID:1200': 'UDSNegativeResponseError' } });
    const logger = new TripLogger(h.deps);
    await logger.start(STUDY_SIGNALS, { studyGroups });
    await runFor(h, 60_000);
    expect(logger.status().study!.group).toBeGreaterThan(1);
    expect(h.reads.filter((r) => r === 'DID:1200')).toHaveLength(3);
    await logger.stop();
  });
});
