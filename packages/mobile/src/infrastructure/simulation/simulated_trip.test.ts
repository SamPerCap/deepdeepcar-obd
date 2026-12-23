/**
 * SPEC 0069 AC5 (RF7) — a 40-minute trip, headless and time-compressed: real discovery on the
 * simulator → trip signals → scheduler → readCode → read tap → chunks → ddc-trip file → decode.
 * Virtual clock: every adapter exchange (AT commands included) costs ADAPTER_MS, plus FRAME_MS per
 * extra CAN frame of the reply; a 30 s link drop at minute 20. Prints the measured file size and
 * per-tier rates (docs/TRIP_FORMAT.md quotes them).
 * SPEC 0070 AC5: the trip reads batches with readCodesByRef (multi-PID/multi-DID, count hint, physical
 * mode 01) as the app does; the same trip over a `legacyClone` adapter is the single-request baseline.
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

import { writeFileSync } from 'fs';
import { gzipSync } from 'zlib';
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
import { addReadTap, currentPidPackSize, linkTuningOf, readCodeByRef, readCodesByRef } from '@/services/sensor_reader';
import { TripLogger } from '@/services/trip_logger';
import { createMemoryTripStore } from '@/services/trip_repository';
import { buildTripExport } from '@/services/trip_export';
import { decodeTripFile, selectTripSignals, type TripFile } from '@/lib/trip_format';
import { planStudyGroups, studyCandidates, studySignals } from '@/lib/study_plan';
import { SimulatedEcuPipe, SIM_STUDY_ENGINE_DIDS, SIM_VIN, type SimulatedEcuOptions } from './simulated_ecu_pipe';

/** Assumed cost of one BLE round trip to the Vgate (SPEC 0058 estimate 80-120 ms; unmeasured). */
const ADAPTER_MS = 100;
/** SPEC 0070: each extra CAN frame of a reply (ISO-TP consecutive frame + BLE notification), assumed. */
const FRAME_MS = 10;
const TRIP_MS = 40 * 60_000;
const DROP_AT_MS = 20 * 60_000;
const DROP_MS = 30_000;

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

interface TripRun {
  file: TripFile;
  json: string;
  tripsStored: number;
}

const stacks: VgateStack[] = [];

/** SPEC 0083: `study` finds the simulator's moving unknown codes and runs a study trip over them. */
async function runTrip(simOptions: SimulatedEcuOptions, study: { adapterMs: number } | null = null): Promise<TripRun> {
  let clock = Date.UTC(2026, 11, 6, 8, 0, 0);
  {
    const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, now: () => clock, ...simOptions });
    const exchange = pipe.writeAndRead.bind(pipe); // every exchange (AT included) costs ADAPTER_MS
    pipe.writeAndRead = async (data: Buffer) => {
      clock += study?.adapterMs ?? ADAPTER_MS;
      await tick();
      const reply = await exchange(data);
      const frames = reply.toString('ascii').split('\r').filter((l) => /^7[0-9A-F]{2}[0-9A-F]+$/.test(l)).length;
      clock += FRAME_MS * Math.max(0, frames - 1);
      return reply;
    };
    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect('SIM:vag_gateway');
    const newStack = (): VgateStack => {
      const s = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
      stacks.push(s);
      return s;
    };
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
      options: { didRange: study ? { start: 0x3a01, end: 0x3a04 } : { start: 0x0000, end: 0x0003 }, delayMs: 0 }
    });
    const index = catalogIndex();
    const all = selectTripSignals(
      reports.flatMap((r) => r.codes.map((c) => c.toJSON())).map((c) => ({ ...c, ecuAddress: c.ecuAddress.toUpperCase() })),
      (key) => index.get(key)
    );
    const signals = study ? studySignals(all) : all;
    const studyGroups = study ? planStudyGroups(studyCandidates(all), {}) : [];
    mockActiveSession = newStack();

    const store = createMemoryTripStore();
    const logger = new TripLogger({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        await tick();
      },
      read: readCodeByRef,
      readBatch: readCodesByRef,
      packSize: currentPidPackSize,
      linkInfo: () => {
        const tuning = linkTuningOf();
        return tuning ? { ...tuning } : null;
      },
      hasSession: () => mockActiveSession !== null,
      addReadTap,
      store,
      appVersion: '0.1.0',
      idleStopMs: 5 * 60_000
    });
    const startedAt = clock;
    const id = await logger.start(signals, { studyGroups });
    let dropped = false;
    while (clock - startedAt < TRIP_MS) {
      if (!dropped && clock - startedAt >= DROP_AT_MS) {
        dropped = true;
        mockActiveSession = null;
        const resumeAt = clock + DROP_MS;
        while (clock < resumeAt) await tick();
        mockActiveSession = newStack(); // the supervisor's silent reconnection: a new stack, same trip
      }
      await tick();
    }
    await logger.stop();
    const tripsStored = (await store.listTrips()).length;
    const file = await buildTripExport(id, store, { device: null, discovery: [{ ecu: '7E0', vin: SIM_VIN }] });
    for (const s of stacks.splice(0)) disposeEcuSessions(s);
    mockActiveSession = null;
    return { file, json: JSON.stringify(file), tripsStored };
  }
}

const byTier = (file: TripFile, tier: string): number[] => file.signals.flatMap((s, i) => (s.tier === tier ? [file.stats[i].hz] : []));
const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

describe('SPEC 0069/0070 — simulated 40-minute trip (SIM:vag_gateway)', () => {
  let file: TripFile;
  let json: string;
  let tripsStored = 0;
  let legacy: TripRun;

  beforeAll(async () => {
    ({ file, json, tripsStored } = await runTrip({}));
    legacy = await runTrip({ legacyClone: true });
  }, 240_000);

  it('logs one 40-minute trip across the reconnect, with every signal sampled', () => {
    expect(tripsStored).toBe(1);
    expect(file.durationMs).toBeGreaterThanOrEqual(TRIP_MS);
    expect(file.durationMs).toBeLessThan(TRIP_MS + 60_000);
    const types = file.events.map((e) => e[1]);
    expect(types).toEqual(expect.arrayContaining(['start', 'link_lost', 'reconnect', 'stop']));
    expect(file.signals.length).toBeGreaterThan(30);
    const skipped = new Set(file.events.filter((e) => e[1] === 'skip').map((e) => e[2]));
    file.stats.forEach((s, i) => {
      if (!skipped.has(i)) expect(s.n).toBeGreaterThan(0);
    });
    expect(file.signals.some((s) => s.ref.includes('@714'))).toBe(true);
  });

  it('samples fast > medium > slow and reports the achieved rates', () => {
    const fast = mean(byTier(file, 'fast'));
    const medium = mean(byTier(file, 'medium'));
    const slow = mean(byTier(file, 'slow'));
    expect(fast).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(slow);
    expect(slow).toBeGreaterThanOrEqual(1 / 120); // at least every 2 minutes even when stretched
    const gz = gzipSync(json).length;
    const counts = { fast: byTier(file, 'fast').length, medium: byTier(file, 'medium').length, slow: byTier(file, 'slow').length };
    const samples = file.stats.reduce((n, s) => n + s.n, 0);
    // eslint-disable-next-line no-console
    console.log(
      `SIMULATED TRIP 40 min: bytes=${json.length} gzip=${gz} samples=${samples} signals=${JSON.stringify(counts)} ` +
        `rps=${file.scheduler.rps} sps=${file.scheduler.sps} periodsMs=${JSON.stringify(file.scheduler.periodsMs)} ` +
        `hz fast=${fast.toFixed(3)} medium=${medium.toFixed(3)} slow=${slow.toFixed(4)} bytesPerSample=${(json.length / samples).toFixed(2)}`
    );
    expect(json.length / samples).toBeLessThan(25); // docs/TRIP_FORMAT.md: ~18.6 bytes per sample
  });

  it('SPEC 0070: packed reads multiply signals/s over the single-request baseline (legacy clone)', () => {
    expect(file.scheduler.link).toEqual({ physicalObd: true, countHint: true, multiPid: true, multiDid: true });
    expect(legacy.file.scheduler.link).toMatchObject({ physicalObd: true, countHint: false, multiPid: false, multiDid: false });
    const packedFast = mean(byTier(file, 'fast'));
    const singleFast = mean(byTier(legacy.file, 'fast'));
    expect(file.scheduler.sps as number).toBeGreaterThan(1.5 * (file.scheduler.rps as number));
    expect(legacy.file.scheduler.sps).toBeCloseTo(legacy.file.scheduler.rps as number, 0);
    expect(packedFast).toBeGreaterThan(2 * singleFast);
    const samples = (f: TripFile): number => f.stats.reduce((n, st) => n + st.n, 0);
    // eslint-disable-next-line no-console
    console.log(
      `SIMULATED 40 min packed: rps=${file.scheduler.rps} sps=${file.scheduler.sps} fastHz=${packedFast.toFixed(3)} samples=${samples(file)} | ` +
        `legacy: rps=${legacy.file.scheduler.rps} sps=${legacy.file.scheduler.sps} fastHz=${singleFast.toFixed(3)} samples=${samples(legacy.file)} ` +
        `medium=${mean(byTier(legacy.file, 'medium')).toFixed(3)} periodsMs packed=${JSON.stringify(file.scheduler.periodsMs)} legacy=${JSON.stringify(legacy.file.scheduler.periodsMs)}`
    );
  });

  it('round-trips and the raw values decode with the catalog formula (rpm within range)', () => {
    const decoded = decodeTripFile(JSON.parse(json));
    decoded.samples.forEach((series, i) => expect(series.length).toBe(file.stats[i].n));
    const rpm = file.signals.findIndex((s) => s.ref === 'PID:0C');
    expect(rpm).toBeGreaterThanOrEqual(0);
    const values = decoded.samples[rpm].map((x) => (x.raw as number) / 4);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(7000);
    expect(Math.max(...values)).toBeGreaterThan(1000);
  });

  it('carries no VIN and no absolute time (RF6)', () => {
    expect(json).not.toContain(SIM_VIN);
    expect(json).not.toMatch(/"startedAt"\s*:\s*1\d{12}/);
    expect(file.startDay).toBe('2026-12-06');
    expect(file.signals.some((s) => /^DID:F1/.test(s.ref))).toBe(false);
  });
});

describe('SPEC 0083 — simulated study trip on a slow link', () => {
  let run: TripRun;
  beforeAll(async () => {
    run = await runTrip({ legacyClone: true }, { adapterMs: 500 }); // 2 exchanges/s, as measured on the car
    // For scripts/identify_codes.py on a file made by the app's own code.
    if (process.env.STUDY_TRIP_OUT) writeFileSync(process.env.STUDY_TRIP_OUT, run.json);
  }, 60_000);

  it('reads every unknown code at least 40 times, with rpm within 10 s', () => {
    const { signals, samples } = decodeTripFile(run.file);
    const of = (ref: string): { tMs: number; raw: number | string }[] => samples[signals.findIndex((s) => s.ref === ref)];
    const rpm = of('PID:0C').map((s) => s.tMs);
    for (const did of Object.keys(SIM_STUDY_ENGINE_DIDS)) {
      const reads = of(`DID:${Number(did).toString(16).toUpperCase()}`);
      expect(reads.length).toBeGreaterThanOrEqual(40);
      const beside = reads.filter((s) => rpm.some((t) => Math.abs(t - s.tMs) <= 10_000)).length;
      expect(beside / reads.length).toBeGreaterThan(0.95); // the link drop leaves a few alone
    }
  });

  it('keeps distance and says which groups it read', () => {
    expect(run.file.scheduler.study!.groups.length).toBeGreaterThanOrEqual(1);
    expect(run.file.scheduler.study!.groups[0].refs).toHaveLength(4);
    const speed = run.file.stats[run.file.signals.findIndex((s) => s.ref === 'PID:0D')];
    expect(speed.n).toBeGreaterThan(200);
  });
});
