/** SPEC 0061 AC3-AC5 — simulator end to end: gateway-routed units, presence and identification. */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { TesterPresentEcuProbe } from '@/infrastructure/ecu_presence_probe';
import { connectorIdentificationPorts } from '@/infrastructure/unit_identification_ports';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { identifyUnit } from '@/application/services/unit_identification';
import type { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DEFAULT_DISCOVERY_OPTIONS } from '@/config/discovery_options';
import { logInfo, logWarn } from '@/lib/logger';
import { SimulatedEcuPipe, SIM_UNIT_PART_NUMBER, SIM_UNIT_SYSTEM_NAME, type SimulatedEcuOptions } from './simulated_ecu_pipe';

function memoryRepo(): ICodeCatalogRepository {
  const store = new Map<string, DiscoveryReport>();
  return { save: async (r) => void store.set(r.ecuAddress, r), load: async (_v, ecu) => store.get(ecu) ?? null };
}

async function setup(options: Partial<SimulatedEcuOptions> = {}) {
  const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, ...options });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:vag_gateway');
  return { pipe, connector };
}

async function discover(connector: Elm327DeviceConnector) {
  const didScanner = new UdsDidScanner(connector);
  const service = new CodeDiscoveryService(new ObdPidScanner(connector), didScanner, memoryRepo());
  return service.discoverAll({
    vehicleId: 'sim',
    presence: new TesterPresentEcuProbe(connector),
    scannerFor: () => didScanner,
    options: { didRange: { start: 0x0000, end: 0x0003 }, delayMs: 0 }
  });
}

beforeEach(() => jest.clearAllMocks());

describe('SIM:vag_gateway (SPEC 0061)', () => {
  it('AC4: reports for the simulated units only (0062 added 746 and 715); every absent unit costs exactly one probe', async () => {
    const { pipe, connector } = await setup();
    pipe.requests.length = 0;
    const reports = await discover(connector);
    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0', '710', '714', '746', '715']);
    expect(connector.capabilities()).toEqual({ canFilter: true, canFlowControl: true });
    const probed = DEFAULT_DISCOVERY_OPTIONS.ecuAddresses.filter((a) => a !== '7E0');
    expect(pipe.requests.filter((r) => r === '3E00')).toHaveLength(probed.length);
    // Units get no DID sweep (no unit catalog DIDs given here): only the engine range 0000..0003.
    expect(pipe.requests.filter((r) => r.startsWith('22'))).toHaveLength(4);
  });

  it('AC3: an adapter without a receive filter stays connected; discovery skips every gateway unit with a log line', async () => {
    const { pipe, connector } = await setup({ noFilter: true });
    pipe.requests.length = 0;
    const reports = await discover(connector);
    expect(connector.isConnected()).toBe(true);
    expect(connector.capabilities()?.canFilter).toBe(false);
    expect(reports.map((r) => r.ecuAddress)).toEqual(['7E0']);
    expect(pipe.requests).not.toContain('ATSH714');
    expect(logInfo).toHaveBeenCalledWith('discovery', expect.stringMatching(/adapter/), expect.objectContaining({ ecu: '714' }));
  });

  it('without ATCRA the simulated bus drops the 77E answer (why the filter is needed)', async () => {
    const { pipe } = await setup();
    const raw = async (cmd: string) => (await pipe.writeAndRead(Buffer.from(cmd + '\r'))).toString('ascii');
    await raw('ATSH714');
    await raw('ATCRA');
    expect(await raw('3E00')).toMatch(/NO DATA/);
    await raw('ATCRA77E');
    expect(await raw('3E00')).toMatch(/^77E027E00/);
  });

  it('AC5: the cluster card assembles the multi-frame F187 and the single-frame F197', async () => {
    const { connector } = await setup();
    const card = await identifyUnit(connectorIdentificationPorts(connector), '714', () => 1);
    expect(card).toEqual({ ecuAddress: '714', readAt: 1, partNumber: SIM_UNIT_PART_NUMBER, systemName: SIM_UNIT_SYSTEM_NAME });
  });

  it('AC5: with flow control unavailable the multi-frame field is absent, the error logged, the rest intact', async () => {
    const { connector } = await setup({ noFlowControl: true });
    const card = await identifyUnit(connectorIdentificationPorts(connector), '714', () => 1);
    expect(card).toEqual({ ecuAddress: '714', readAt: 1, systemName: SIM_UNIT_SYSTEM_NAME });
    expect(logWarn).toHaveBeenCalledWith('unit_identification', expect.any(String), expect.objectContaining({ did: 'F187', error: 'AdapterUnsupportedError' }));
    // The engine still reads normally afterwards.
    await expect(connector.send(Buffer.from([0x01, 0x0c]))).resolves.toHaveLength(4);
  });

  it('the engine card asks 09 00 and only the advertised info types (the sim advertises VIN only)', async () => {
    const { pipe, connector } = await setup();
    const card = await identifyUnit(connectorIdentificationPorts(connector), '7E0', () => 1);
    expect(card).toEqual({ ecuAddress: '7E0', readAt: 1 });
    expect(pipe.requests).toContain('0900');
    expect(pipe.requests).not.toContain('0904');
  });
});
