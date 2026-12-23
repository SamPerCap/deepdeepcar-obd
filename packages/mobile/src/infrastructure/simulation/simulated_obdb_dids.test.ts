/** SPEC 0059 AC5 — simulator end to end: discovery probes the OBDb engine DIDs and readCode decodes them. */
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
import { engineCatalogDids } from '@/infrastructure/sensor_catalog_loader';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { readCode } from '@/services/sensor_reader';
import { SimulatedEcuPipe } from './simulated_ecu_pipe';

describe('SPEC 0059 — OBDb engine DIDs in the simulator', () => {
  let stack: VgateStack;
  let engine: DiscoveryReport;
  let progress: Array<{ scanned: number; total: number }>;

  beforeAll(async () => {
    const pipe = new SimulatedEcuPipe('multi_ecu', { latencyMs: 0 });
    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect('SIM:multi_ecu');
    stack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
    const saved: DiscoveryReport[] = [];
    const didScanner = new UdsDidScanner(connector);
    const service = new CodeDiscoveryService(
      new ObdPidScanner(connector),
      didScanner,
      { save: async (r) => void saved.push(r), load: async () => null },
      engineCatalogDids()
    );
    progress = [];
    await service.discoverAll({
      vehicleId: 'sim',
      presence: new TesterPresentEcuProbe(connector),
      scannerFor: () => didScanner,
      options: { didRange: { start: 0x0000, end: 0x0035 }, delayMs: 0, ecuAddresses: ['7E0', '7E1'] },
      onProgress: (p) => progress.push(p)
    });
    engine = saved.find((r) => r.ecuAddress === '7E0') as DiscoveryReport;
    mockActiveSession = stack;
  });

  afterAll(() => {
    disposeEcuSessions(stack);
    mockActiveSession = null;
  });

  const statusOf = (id: string): string | undefined => engine.codes.find((c) => c.kind === 'DID' && c.id === id)?.status;

  it('discovery finds 24FC, 11BD and 14CB as SUPPORTED; the other OBDb DIDs answer requestOutOfRange', () => {
    expect(statusOf('24FC')).toBe('SUPPORTED');
    expect(statusOf('11BD')).toBe('SUPPORTED');
    expect(statusOf('14CB')).toBe('SUPPORTED');
    for (const id of ['14B4', '102A', '102B', '11F0', '10E0', '1010', '1097']) expect(statusOf(id)).toBe('NOT_SUPPORTED');
  });

  it('pedal PID 49 is discovered through the 0x40 bitmap', () => {
    expect(engine.codes.some((c) => c.kind === 'PID' && c.id === '49' && c.status === 'SUPPORTED')).toBe(true);
  });

  it('progress counts the catalog DIDs in the same sweep (0x36 range DIDs + the catalog DIDs outside it)', () => {
    // 13 OBDb engine DIDs (SPEC 0059 + 0062 11BA/15A4/113F) and 5 confirmed candidates (SPEC 0085); the deprecated VAG 0093 is no longer probed.
    const outside = engineCatalogDids().filter((did) => did > 0x35).length;
    expect(outside).toBe(18);
    const engineProgress = progress.filter((p) => !('ecuAddress' in p));
    expect(engineProgress.at(-1)).toEqual(expect.objectContaining({ scanned: 0x36 + outside, total: 0x36 + outside }));
  });

  it.each([
    ['24FC', 40, 'L'],
    ['11BD', 85.3, '°C'],
    ['14CB', 3, 'marcha']
  ])('readCode DID:%s returns %d %s', async (code, value, unit) => {
    const reading = await readCode({ kind: 'DID', code });
    expect(reading.value).toBeCloseTo(value, 5);
    expect(reading.unit).toBe(unit);
  });
});
