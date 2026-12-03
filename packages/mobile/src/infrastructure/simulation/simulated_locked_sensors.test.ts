/** SPEC 0057 AC7 — simulator end to end: multi-ECU discovery, then «Reintentar en sesión extendida». */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { TesterPresentEcuProbe } from '@/infrastructure/ecu_presence_probe';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { retryInExtendedSession } from '@/application/services/extended_session_retry';
import type { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { handlerFor, disposeEcuSessions } from '@/services/ecu_sessions';
import { SimulatedEcuPipe } from './simulated_ecu_pipe';
import type { ScenarioId } from './vehicle_model';

function memoryRepo(): ICodeCatalogRepository & { all(): DiscoveryReport[] } {
  const store = new Map<string, DiscoveryReport>();
  return {
    save: async (r) => void store.set(r.ecuAddress, r),
    load: async (_v, ecu) => store.get(ecu) ?? null,
    all: () => [...store.keys()].sort().map((k) => store.get(k) as DiscoveryReport)
  };
}

const status = (r: DiscoveryReport, id: string): string | undefined => r.codes.find((c) => c.kind === 'DID' && c.id === id)?.status;

async function setup(scenario: ScenarioId, rejectExtendedSession = false) {
  const pipe = new SimulatedEcuPipe(scenario, { latencyMs: 0, rejectExtendedSession });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:' + scenario);
  const stack: VgateStack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
  const repo = memoryRepo();
  const didScanner = new UdsDidScanner(connector);
  const service = new CodeDiscoveryService(new ObdPidScanner(connector), didScanner, repo);
  await service.discoverAll({
    vehicleId: 'sim',
    presence: new TesterPresentEcuProbe(connector),
    scannerFor: () => didScanner,
    options: { didRange: { start: 0x0000, end: 0x0035 }, delayMs: 0, ecuAddresses: ['7E0', '7E1', '7E2'] }
  });
  const retry = () =>
    retryInExtendedSession(
      {
        loadReports: async () => repo.all(),
        save: repo.save,
        openExtendedSession: (ecu) => handlerFor(stack, ecu, (op) => op()).retryExtendedSession(),
        scannerFor: () => didScanner,
        delayMs: 0
      },
      'sim'
    );
  return { pipe, stack, repo, retry };
}

describe('SPEC 0057 — locked sensors and multi-ECU in the simulator', () => {
  let stack: VgateStack | undefined;
  afterEach(() => {
    if (stack) disposeEcuSessions(stack);
    stack = undefined;
  });

  it('discovery finds 0010 (needs session) and 0020 (locked) on the engine and 0030 on the gearbox; 7E2 absent', async () => {
    const s = await setup('multi_ecu');
    stack = s.stack;
    const [engine, tcm] = s.repo.all();
    expect(s.repo.all().map((r) => r.ecuAddress)).toEqual(['7E0', '7E1']);
    expect(status(engine, '0010')).toBe('NEGATIVE');
    expect(engine.codes.find((c) => c.id === '0010')?.nrc).toBe(0x7f);
    expect(status(engine, '0020')).toBe('LOCKED');
    expect(status(tcm, '0030')).toBe('SUPPORTED');
    expect(s.pipe.requests).toContain('ATSH7E1');
    expect(s.pipe.requests).toContain('ATSH7E2');
  });

  it('the retry opens 10 03 per ECU, promotes 0010 and leaves 0020 locked (no SecurityAccess)', async () => {
    const s = await setup('multi_ecu');
    stack = s.stack;
    const results = await s.retry();
    expect(results).toEqual([{ ecuAddress: '7E0', sessionRejected: false, retried: 2, promoted: ['0010'], stillProtected: 1 }]);
    const [engine] = s.repo.all();
    expect(status(engine, '0010')).toBe('SUPPORTED');
    expect(status(engine, '0020')).toBe('LOCKED');
    expect(s.pipe.requests.some((r) => r.startsWith('27'))).toBe(false);
  });

  it('with the extended session rejected, nothing is probed and the result says so', async () => {
    const s = await setup('healthy', true);
    stack = s.stack;
    const results = await s.retry();
    expect(results).toEqual([{ ecuAddress: '7E0', sessionRejected: true, retried: 0, promoted: [], stillProtected: 2 }]);
    expect(status(s.repo.all()[0], '0010')).toBe('NEGATIVE');
  });
});
