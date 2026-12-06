/**
 * SPEC 0069 AC5 (RF7) — a 40-minute trip, headless and time-compressed: real discovery on the
 * simulator → trip signals → scheduler → readCode → read tap → chunks → ddc-trip file → decode.
 * Virtual clock: every adapter exchange (AT commands included) costs ADAPTER_MS; a 30 s link drop
 * at minute 20. Prints the measured file size and per-tier rates (docs/TRIP_FORMAT.md quotes them).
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
import { addReadTap, readCodeByRef } from '@/services/sensor_reader';
import { TripLogger } from '@/services/trip_logger';
import { createMemoryTripStore } from '@/services/trip_repository';
import { buildTripExport } from '@/services/trip_export';
import { decodeTripFile, selectTripSignals, type TripFile } from '@/lib/trip_format';
import { SimulatedEcuPipe, SIM_VIN } from './simulated_ecu_pipe';

/** Assumed cost of one BLE round trip to the Vgate (SPEC 0058 estimate 80-120 ms; unmeasured). */
const ADAPTER_MS = 100;
const TRIP_MS = 40 * 60_000;
const DROP_AT_MS = 20 * 60_000;
const DROP_MS = 30_000;

const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

describe('SPEC 0069 — simulated 40-minute trip (SIM:vag_gateway)', () => {
  let clock = Date.UTC(2026, 11, 6, 8, 0, 0);
  const stacks: VgateStack[] = [];
  let file: TripFile;
  let json: string;
  let tripsStored = 0;

  beforeAll(async () => {
    const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, now: () => clock });
    const exchange = pipe.writeAndRead.bind(pipe); // every exchange (AT included) costs ADAPTER_MS
    pipe.writeAndRead = async (data: Buffer) => {
      clock += ADAPTER_MS;
      await tick();
      return exchange(data);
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
      options: { didRange: { start: 0x0000, end: 0x0003 }, delayMs: 0 }
    });
    const index = catalogIndex();
    const signals = selectTripSignals(
      reports.flatMap((r) => r.codes.map((c) => c.toJSON())).map((c) => ({ ...c, ecuAddress: c.ecuAddress.toUpperCase() })),
      (key) => index.get(key)
    );
    mockActiveSession = newStack();

    const store = createMemoryTripStore();
    const logger = new TripLogger({
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
        await tick();
      },
      read: readCodeByRef,
      hasSession: () => mockActiveSession !== null,
      addReadTap,
      store,
      appVersion: '0.1.0',
      idleStopMs: 5 * 60_000
    });
    const startedAt = clock;
    const id = await logger.start(signals);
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
    tripsStored = (await store.listTrips()).length;
    file = await buildTripExport(id, store, { device: null, discovery: [{ ecu: '7E0', vin: SIM_VIN }] });
    json = JSON.stringify(file);
  }, 120_000);

  afterAll(() => {
    for (const s of stacks) disposeEcuSessions(s);
    mockActiveSession = null;
  });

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
    const byTier = (tier: string): number[] => file.signals.flatMap((s, i) => (s.tier === tier ? [file.stats[i].hz] : []));
    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    const fast = mean(byTier('fast'));
    const medium = mean(byTier('medium'));
    const slow = mean(byTier('slow'));
    expect(fast).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(slow);
    expect(slow).toBeGreaterThanOrEqual(1 / 120); // at least every 2 minutes even when stretched
    const gz = gzipSync(json).length;
    const counts = { fast: byTier('fast').length, medium: byTier('medium').length, slow: byTier('slow').length };
    const samples = file.stats.reduce((n, s) => n + s.n, 0);
    // eslint-disable-next-line no-console
    console.log(
      `SIMULATED TRIP 40 min: bytes=${json.length} gzip=${gz} samples=${samples} signals=${JSON.stringify(counts)} ` +
        `rps=${file.scheduler.rps} periodsMs=${JSON.stringify(file.scheduler.periodsMs)} ` +
        `hz fast=${fast.toFixed(3)} medium=${medium.toFixed(3)} slow=${slow.toFixed(4)} bytesPerSample=${(json.length / samples).toFixed(2)}`
    );
    expect(json.length).toBeLessThan(300_000); // budget in docs/TRIP_FORMAT.md (measured ~201 KB)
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
