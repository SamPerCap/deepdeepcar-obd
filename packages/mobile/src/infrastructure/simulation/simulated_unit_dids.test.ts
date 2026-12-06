/** SPEC 0062 AC3-AC5 — simulator end to end: unit catalog DIDs discovered, pinned and read live. */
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
import { readCodeByRef } from '@/services/sensor_reader';
import { identifyCodes, identifiedRef, isIdentified } from '@/lib/identify_codes';
import { sanitizePinned } from '@/lib/sensor_display_catalog';
import { planPollCycle } from '@/lib/poll_plan';
import { SimulatedEcuPipe, SIM_UNIT_DIDS } from './simulated_ecu_pipe';

describe('SPEC 0062 — unit catalog DIDs in SIM:vag_gateway', () => {
  let pipe: SimulatedEcuPipe;
  let stack: VgateStack;
  let reports: DiscoveryReport[];
  let discoveryRequests: string[];

  beforeAll(async () => {
    pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0 });
    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect('SIM:vag_gateway');
    stack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
    const store = new Map<string, DiscoveryReport>();
    const didScanner = new UdsDidScanner(connector);
    const service = new CodeDiscoveryService(
      new ObdPidScanner(connector),
      didScanner,
      { save: async (r) => void store.set(r.ecuAddress, r), load: async (_v, ecu) => store.get(ecu) ?? null },
      engineCatalogDids(),
      unitCatalogDids()
    );
    pipe.requests.length = 0;
    reports = await service.discoverAll({
      vehicleId: 'sim',
      presence: new TesterPresentEcuProbe(connector),
      scannerFor: () => didScanner,
      options: { didRange: { start: 0x0000, end: 0x0003 }, delayMs: 0 }
    });
    discoveryRequests = [...pipe.requests];
    mockActiveSession = stack;
  });

  afterAll(() => {
    disposeEcuSessions(stack);
    mockActiveSession = null;
  });

  const report = (ecu: string): DiscoveryReport => reports.find((r) => r.ecuAddress === ecu) as DiscoveryReport;

  /** DIDs sent while each header was active, from the adapter's request log. */
  function didsPerHeader(requests: readonly string[]): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    let header = '7DF';
    for (const r of requests) {
      if (r.startsWith('ATSH')) header = r.slice(4);
      else if (r.startsWith('22')) (out[header] ??= []).push(r.slice(2));
    }
    return out;
  }

  it('AC3: each present unit is probed with exactly its own catalog DIDs, nothing else', () => {
    const sent = didsPerHeader(discoveryRequests);
    const units = unitCatalogDids();
    for (const ecu of ['710', '714', '746', '715']) {
      const expected = [...units[ecu]].sort((a, b) => a - b).map((d) => d.toString(16).toUpperCase().padStart(4, '0'));
      expect(sent[ecu]).toEqual(expected);
    }
    expect(sent['713']).toBeUndefined(); // ABS not present in the simulator: only its 3E 00 probe
  });

  it('AC3: the deprecated A/C DIDs are not probed on the engine', () => {
    const sent = didsPerHeader(discoveryRequests);
    expect(sent['7E0'] ?? []).not.toContain('0093');
    const engineDids = [...(sent['7DF'] ?? []), ...(sent['7E0'] ?? [])];
    expect(engineDids).not.toContain('0093');
  });

  it('AC3: the simulated answers become SUPPORTED, the rest NOT_SUPPORTED, per unit', () => {
    for (const [ecu, dids] of Object.entries(SIM_UNIT_DIDS)) {
      const codes = report(ecu).codes;
      for (const did of Object.keys(dids).map((d) => Number(d).toString(16).toUpperCase().padStart(4, '0'))) {
        expect(codes.find((c) => c.id === did)?.status).toBe('SUPPORTED');
      }
      expect(codes.filter((c) => c.status === 'SUPPORTED')).toHaveLength(Object.keys(dids).length);
      expect(codes.filter((c) => c.status !== 'SUPPORTED').every((c) => c.status === 'NOT_SUPPORTED')).toBe(true);
    }
  });

  it('AC5: identified with their unit, pinnable and read live (1014@714, 2A0A@710)', async () => {
    const refs = reports.flatMap((r) => identifyCodes(r.codes, catalogIndex()).filter(isIdentified).map(identifiedRef));
    expect(refs).toEqual(expect.arrayContaining(['DID:1014@714', 'DID:2A0A@710', 'DID:2203@714', 'DID:2609@746', 'DID:2353@715']));
    expect(sanitizePinned(['DID:1014@714', 'DID:2A0A@710'])).toEqual(['DID:1014@714', 'DID:2A0A@710']);

    const outside = await readCodeByRef('DID:1014@714');
    expect(outside.value).toBeCloseTo(9.5, 5); // OBDb 2023 capture 0x77
    expect(outside.unit).toBe('°C');
    const battery = await readCodeByRef('DID:2A0A@710');
    expect(battery.value).toBe(15); // OBDb 2023 capture 0x37
    expect((await readCodeByRef('DID:2203@714')).value).toBe(15501);
  });

  it('AC4: one cycle of two 714 codes and one engine code switches to 714 once', async () => {
    const refs = ['DID:2203@714', 'DID:11BD', 'DID:1014@714'];
    const polledAt = new Map<string, number>();
    const runCycle = async (now: number): Promise<string[]> => {
      pipe.requests.length = 0;
      for (const ref of planPollCycle(refs, polledAt, now)) {
        polledAt.set(ref, now);
        await readCodeByRef(ref);
      }
      return [...pipe.requests];
    };
    // Warm-up (sessions opened), then a fresh cycle starting from the engine header.
    await runCycle(0);
    await readCodeByRef('DID:11BD');
    const cycle = await runCycle(10_000);
    expect(cycle.filter((r) => r === 'ATSH714')).toHaveLength(1);
    expect(cycle.filter((r) => r.startsWith('22')).length).toBe(3);
    // 1 s later the 714 codes are skipped: only the engine is read.
    const next = await runCycle(11_000);
    expect(next.filter((r) => r.startsWith('22'))).toEqual(['2211BD']);
    expect(next).not.toContain('ATSH714');
  });
});
