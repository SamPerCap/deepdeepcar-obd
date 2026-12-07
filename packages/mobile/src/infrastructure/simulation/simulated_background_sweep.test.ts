/**
 * SPEC 0071 AC6 — the background DID sweep sharing the bus with the trip logger, headless, on a
 * discrete-event virtual clock (every adapter exchange, AT included, costs ADAPTER_MS; nothing else
 * advances time but sleeps). A 3-minute trip with the sweep, a disconnect, then a second 3-minute
 * trip on a new connection that resumes the sweep from the stored progress; the same 3-minute trip
 * without the sweep is the baseline. Prints the sweep's DIDs/min (the SPEC report quotes it).
 */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));

let mockActiveSession: unknown = null;
jest.mock('@/store/device_store', () => ({
  useDeviceStore: { getState: () => ({ activeSession: mockActiveSession, setEcuSilent: jest.fn() }), setState: jest.fn() }
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { TesterPresentEcuProbe } from '@/infrastructure/ecu_presence_probe';
import { catalogIndex, engineCatalogDids, unitCatalogDids } from '@/infrastructure/sensor_catalog_loader';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { addReadTap, currentPidPackSize, readCodeByRef, readCodesByRef } from '@/services/sensor_reader';
import { TripLogger } from '@/services/trip_logger';
import { createMemoryTripStore } from '@/services/trip_repository';
import { buildTripExport } from '@/services/trip_export';
import { decodeTripFile, selectTripSignals, type TripFile, type TripSignal } from '@/lib/trip_format';
import { sweepPorts, sweepRanges } from '@/services/did_sweep_runner';
import { runDidSweep, type DidSweepResult } from '@/application/services/did_sweep_service';
import { orderSweepUnits, planSweep, plannedRequests, type SweepProgress } from '@/application/services/did_sweep_plan';
import { IDLE_CONTEXT, type BusContext } from '@/application/services/did_sweep_pacing';
import type { SweepChunkRecord } from '@/application/services/did_sweep_record';
import { SWEEP_PACING, SWEEP_SILENT_RUN } from '@/config/did_sweep_ranges';
import { unitProgress } from '@/lib/did_sweep_progress';
import { SweepBusMeter } from '@/services/sweep_bus_stats';
import { SimulatedEcuPipe } from './simulated_ecu_pipe';

const ADAPTER_MS = 100;
const TRIP_MS = 3 * 60_000;
const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

/** Discrete-event clock: sleeps wake in time order; time only moves when every task is waiting. */
class VirtualClock {
  now = Date.UTC(2026, 11, 7, 8, 0, 0);
  private timers: { at: number; seq: number; wake: () => void }[] = [];
  private seq = 0;

  sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
    new Promise((resolve) => {
      if (signal?.aborted) return resolve();
      const entry = { at: this.now + Math.max(0, ms), seq: this.seq++, wake: resolve };
      this.timers.push(entry);
      signal?.addEventListener('abort', () => {
        this.timers = this.timers.filter((t) => t !== entry);
        resolve();
      });
    });

  /** Runs until `until` (virtual). */
  async runUntil(until: number): Promise<void> {
    while (this.now < until) {
      for (let i = 0; i < 8; i++) await tick();
      if (this.timers.length === 0) {
        this.now = until;
        break;
      }
      this.timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
      const next = this.timers.shift()!;
      this.now = Math.max(this.now, next.at);
      next.wake();
    }
    for (let i = 0; i < 8; i++) await tick();
  }
}

interface Rig {
  clock: VirtualClock;
  pipe: SimulatedEcuPipe;
  newStack(): VgateStack;
  signals: TripSignal[];
  units: string[];
}

const stacks: VgateStack[] = [];

async function rig(): Promise<Rig> {
  const clock = new VirtualClock();
  const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, now: () => clock.now });
  const exchange = pipe.writeAndRead.bind(pipe);
  pipe.writeAndRead = async (data: Buffer) => {
    await clock.sleep(ADAPTER_MS);
    return exchange(data);
  };
  const connector = new Elm327DeviceConnector(pipe);
  // Discovery runs before the clock is driven: let its sleeps resolve at once.
  const realSleep = clock.sleep;
  clock.sleep = async () => undefined;
  await connector.connect('SIM:vag_gateway');
  const didScanner = new UdsDidScanner(connector);
  const saved = new Map<string, DiscoveryReport>();
  const reports = await new CodeDiscoveryService(
    new ObdPidScanner(connector),
    didScanner,
    { save: async (r) => void saved.set(r.ecuAddress, r), load: async (_v, ecu) => saved.get(ecu) ?? null },
    engineCatalogDids(),
    unitCatalogDids()
  ).discoverAll({
    vehicleId: 'sim',
    presence: new TesterPresentEcuProbe(connector),
    scannerFor: () => didScanner,
    options: { didRange: { start: 0x0000, end: 0x0003 }, delayMs: 0 }
  });
  clock.sleep = realSleep;
  const index = catalogIndex();
  const signals = selectTripSignals(
    reports.flatMap((r) => r.codes.map((c) => c.toJSON())).map((c) => ({ ...c, ecuAddress: c.ecuAddress.toUpperCase() })),
    (key) => index.get(key)
  );
  const newStack = (): VgateStack => {
    const s = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
    stacks.push(s);
    return s;
  };
  return { clock, pipe, newStack, signals, units: reports.map((r) => r.ecuAddress.toUpperCase()) };
}

interface TripOutcome {
  at: Record<string, number>;
  file: TripFile;
  sweep: DidSweepResult | null;
  sent: string[];
  busyMs: number;
}

/** One 3-minute trip on a new connection; with `progress` the sweep runs next to it and resumes from there. */
async function trip(r: Rig, progress: SweepProgress[] | null, records: SweepChunkRecord[]): Promise<TripOutcome> {
  const { clock } = r;
  mockActiveSession = r.newStack();
  const store = createMemoryTripStore();
  const meter = new SweepBusMeter();
  const logger = new TripLogger({
    now: () => clock.now,
    sleep: (ms) => clock.sleep(ms),
    read: readCodeByRef,
    readBatch: readCodesByRef,
    packSize: currentPidPackSize,
    hasSession: () => mockActiveSession !== null,
    addReadTap,
    store,
    appVersion: '0.1.0',
    idleStopMs: 5 * 60_000,
    sweepStats: progress ? () => meter.stats(clock.now) : undefined
  });
  const startedAt = clock.now;
  const mark = r.pipe.requests.length;
  const id = await logger.start(r.signals);
  const sent: string[] = [];
  const controller = new AbortController();
  let sweepRun: Promise<DidSweepResult> | null = null;
  if (progress) {
    const context = (): BusContext => {
      const lag = logger.fastLag();
      return lag ? { use: 'trip', fastPeriodMs: lag.periodMs, fastLag: lag.lag } : IDLE_CONTEXT;
    };
    const ports = sweepPorts(mockActiveSession as VgateStack, async (rec) => void records.push(rec), {
      context,
      now: () => clock.now,
      sleep: clock.sleep,
      meter
    });
    const request = ports.request;
    ports.request = (ecu, data) => {
      sent.push(`${data.toString('hex').toUpperCase()}@${ecu}`);
      return request(ecu, data);
    };
    const remaining = Object.fromEntries(r.units.map((u) => [u, plannedRequests(planSweep([u], sweepRanges([u]), progress))]));
    const units = orderSweepUnits(r.units, remaining).filter((u) => remaining[u] > 0);
    sweepRun = runDidSweep(ports, planSweep(units, sweepRanges(units), progress), {
      vehicleId: 'sim',
      delayMs: SWEEP_PACING.gapMs,
      backoffMs: 1000,
      signal: controller.signal,
      silentRun: SWEEP_SILENT_RUN
    });
  }
  await clock.runUntil(startedAt + TRIP_MS);
  const at: Record<string, number> = {};
  for (const c of r.pipe.requests.slice(mark)) {
    const k = c.startsWith('AT') ? c.replace(/[0-9A-F]+$/, '') : c.slice(0, 2);
    at[k] = (at[k] ?? 0) + 1;
  }
  // Disconnect: the sweep stops after its in-flight request, the trip ends.
  controller.abort();
  const stopping = logger.stop();
  const sweepDone = sweepRun ? sweepRun.catch(() => null) : Promise.resolve(null);
  await clock.runUntil(clock.now + 5_000);
  await stopping;
  const sweep = await sweepDone;
  mockActiveSession = null;
  const file = await buildTripExport(id, store, { device: null, discovery: [] });
  return { at, file, sweep, sent, busyMs: meter.busyAt(clock.now) };
}

/** The sweep for 3 minutes with no trip logging (the bus is otherwise idle): its full pace. */
async function sweepAlone(r: Rig, progress: SweepProgress[], records: SweepChunkRecord[]): Promise<{ sent: number; busyMs: number }> {
  const { clock } = r;
  mockActiveSession = r.newStack();
  const meter = new SweepBusMeter();
  const ports = sweepPorts(mockActiveSession as VgateStack, async (rec) => void records.push(rec), { context: () => IDLE_CONTEXT, now: () => clock.now, sleep: clock.sleep, meter });
  let sent = 0;
  const request = ports.request;
  ports.request = (ecu, data) => {
    sent++;
    return request(ecu, data);
  };
  const remaining = Object.fromEntries(r.units.map((u) => [u, plannedRequests(planSweep([u], sweepRanges([u]), progress))]));
  const units = orderSweepUnits(r.units, remaining).filter((u) => remaining[u] > 0);
  const controller = new AbortController();
  const run = runDidSweep(ports, planSweep(units, sweepRanges(units), progress), {
    vehicleId: 'sim',
    delayMs: SWEEP_PACING.gapMs,
    backoffMs: 1000,
    signal: controller.signal,
    silentRun: SWEEP_SILENT_RUN
  }).catch(() => null);
  const start = clock.now;
  await clock.runUntil(start + TRIP_MS);
  controller.abort();
  await clock.runUntil(clock.now + 5_000);
  await run;
  mockActiveSession = null;
  return { sent, busyMs: meter.busyAt(clock.now) };
}

/** Progress rows as the repository would hold them (latest doneUntil per chunk). */
function progressOf(records: readonly SweepChunkRecord[]): SweepProgress[] {
  const byKey = new Map<string, SweepProgress>();
  for (const r of records) {
    const key = `${r.ecu}:${r.start}`;
    const prev = byKey.get(key);
    byKey.set(key, { ecu: r.ecu, start: r.start, end: r.end, doneUntil: r.doneUntil, startedAt: prev?.startedAt ?? r.at, updatedAt: r.at });
  }
  return [...byKey.values()];
}

/** p95 of the gaps between consecutive samples of the fast-tier signals (ms). */
const fastGapP95 = (file: TripFile): number => {
  const decoded = decodeTripFile(JSON.parse(JSON.stringify(file)));
  const gaps: number[] = [];
  file.signals.forEach((s, i) => {
    if (s.tier !== 'fast') return;
    const t = decoded.samples[i].map((x) => x.tMs);
    for (let k = 1; k < t.length; k++) gaps.push(t[k] - t[k - 1]);
  });
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length * 0.95)] ?? 0;
};

const fastHz = (file: TripFile): number => {
  const xs = file.signals.flatMap((s, i) => (s.tier === 'fast' ? [file.stats[i].hz] : []));
  return xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
};

describe('SPEC 0071 AC6 — background sweep across two short trips (SIM:vag_gateway)', () => {
  let baseline: TripOutcome;
  let first: TripOutcome;
  let second: TripOutcome;
  let records: SweepChunkRecord[];
  let firstProgress: SweepProgress[];
  let units: string[];
  let firstRecords = 0;
  let alone: { sent: number; busyMs: number };

  beforeAll(async () => {
    const base = await rig();
    baseline = await trip(base, null, []);
    const r = await rig();
    units = r.units;
    records = [];
    first = await trip(r, [], records);
    firstProgress = progressOf(records);
    firstRecords = records.length;
    second = await trip(r, firstProgress, records);
    alone = await sweepAlone(r, progressOf(records), records);
    for (const st of stacks.splice(0)) disposeEcuSessions(st);
  }, 240_000);

  it('the sweep keeps at most its share of the bus during a trip', () => {
    for (const t of [first, second]) {
      expect(t.sent.length).toBeGreaterThan(50);
      expect(t.busyMs / TRIP_MS).toBeLessThanOrEqual(SWEEP_PACING.tripShare + 0.02);
      expect(t.file.scheduler.sweep).toMatchObject({ share: SWEEP_PACING.tripShare, requests: t.sent.length });
    }
    expect(baseline.file.scheduler.sweep).toBeNull();
  });

  it('the trip keeps its signals/s within the share, and fast signals are never delayed by a whole period', () => {
    const base = baseline.file.scheduler.sps as number;
    for (const t of [first, second]) {
      expect(t.file.scheduler.sps as number).toBeGreaterThanOrEqual((1 - SWEEP_PACING.tripShare - 0.05) * base);
      // p95 gap between two samples of a fast signal grows by less than one fast period
      expect(fastGapP95(t.file) - fastGapP95(baseline.file)).toBeLessThan(t.file.scheduler.periodsMs.fast);
    }
  });

  it('starts with the small units and the second trip resumes from done_until with no DID sent twice', () => {
    expect(first.sent[0]).toBe('220400@714'); // 714 first; its lowest range is VW_Flash 0400-04FF
    const firstSet = new Set(first.sent);
    const persistedFirst = new Set(
      records.slice(0, firstRecords).flatMap((rec) => {
        const out: string[] = [];
        for (let d = rec.start; d <= rec.doneUntil; d++) out.push(`22${d.toString(16).toUpperCase().padStart(4, '0')}@${rec.ecu}`);
        return out;
      })
    );
    const repeated = second.sent.filter((c) => persistedFirst.has(c));
    expect(repeated).toEqual([]);
    const lastFirst = firstProgress.filter((p) => p.ecu === '714').sort((a, b) => b.start - a.start)[0];
    const next = lastFirst.doneUntil === lastFirst.end ? null : lastFirst.doneUntil + 1;
    if (next !== null) expect(second.sent[0]).toBe(`22${next.toString(16).toUpperCase().padStart(4, '0')}@714`);
    expect(firstSet.size).toBeGreaterThan(0);
  });

  it('reports the sweep pace (DIDs per minute) and the per-unit progress', () => {
    const perMin = (t: TripOutcome): number => (t.sent.length / TRIP_MS) * 60_000;
    const progress = progressOf(records);
    const pct = Object.fromEntries(units.map((u) => [u, unitProgress(u, progress).pct]));
    // eslint-disable-next-line no-console
    console.log(
      `SIMULATED BACKGROUND SWEEP 2 x 3 min @${ADAPTER_MS} ms/exchange: trip1=${first.sent.length} DIDs (${perMin(first).toFixed(1)}/min, ` +
        `busy ${(first.busyMs / TRIP_MS).toFixed(3)}), trip2=${second.sent.length} DIDs (${perMin(second).toFixed(1)}/min), ` +
        `fastHz baseline=${fastHz(baseline.file).toFixed(3)} with=${fastHz(first.file).toFixed(3)}/${fastHz(second.file).toFixed(3)} ` +
        `sps baseline=${baseline.file.scheduler.sps} with=${first.file.scheduler.sps}/${second.file.scheduler.sps} ` +
        `p95 fast gap baseline=${fastGapP95(baseline.file)} with=${Math.round(fastGapP95(first.file))}/${Math.round(fastGapP95(second.file))} ` +
        `| no trip: ${alone.sent} DIDs (${((alone.sent / TRIP_MS) * 60_000).toFixed(1)}/min, busy ${(alone.busyMs / TRIP_MS).toFixed(3)}) pct=${JSON.stringify(pct)} ` +
        `planned 714=${unitProgress('714', []).planned} 7E0=${unitProgress('7E0', []).planned}`
    );
    expect(pct['714']).toBeGreaterThan(0);
    expect(alone.sent).toBeGreaterThan(5 * second.sent.length); // without a trip the sweep runs at near full pace
  });
});
