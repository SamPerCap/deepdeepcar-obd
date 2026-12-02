/**
 * SPEC 0028 (contract §6.1) — discovery_runner.ts: thin seam between
 * SettingsScreen and the ported domain logic. Verifies `runDiscovery`
 * constructs a fresh ObdPidScanner(session.connector) +
 * UdsDidScanner(session.connector) + the discoveryRepository singleton, wires
 * them into a CodeDiscoveryService, and calls `discover` with
 * `{ vehicleId: LOCAL_VEHICLE_ID, onProgress }`, returning its result
 * unchanged. All 3 collaborators are automocked so this is a pure
 * wiring test (their own behaviour is covered elsewhere).
 */
jest.mock('@/application/services/code_discovery_service');
jest.mock('@/infrastructure/obd_pid_scanner');
jest.mock('@/infrastructure/uds_did_scanner');
jest.mock('@/services/discovery_repository', () => ({ discoveryRepository: {} }));

import { runDiscovery, LOCAL_VEHICLE_ID } from './discovery_runner';
import { enqueueTransportOp } from '@/services/sensor_reader';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';

const MockedCodeDiscoveryService = CodeDiscoveryService as jest.MockedClass<typeof CodeDiscoveryService>;
const MockedObdPidScanner = ObdPidScanner as jest.MockedClass<typeof ObdPidScanner>;
const MockedUdsDidScanner = UdsDidScanner as jest.MockedClass<typeof UdsDidScanner>;

describe('runDiscovery (SPEC 0028 §6)', () => {
  const fakeSession = { connector: { id: 'connector' }, handler: { id: 'handler' } } as unknown as VgateStack;
  const onProgress = jest.fn();
  const fakeReport = { id: 'fake-report' } as unknown as DiscoveryReport;

  beforeEach(() => {
    jest.clearAllMocks();
    (MockedCodeDiscoveryService.prototype.discover as jest.Mock).mockResolvedValue(fakeReport);
  });

  it('builds the discovery stack: ObdPidScanner(connector), UdsDidScanner(connector), discoveryRepository', async () => {
    await runDiscovery(fakeSession, onProgress);

    expect(MockedObdPidScanner).toHaveBeenCalledTimes(1);
    expect(MockedObdPidScanner).toHaveBeenCalledWith(fakeSession.connector);
    expect(MockedUdsDidScanner).toHaveBeenCalledTimes(1);
    expect(MockedUdsDidScanner).toHaveBeenCalledWith(fakeSession.connector);

    expect(MockedCodeDiscoveryService).toHaveBeenCalledTimes(1);
    const [pidScannerArg, didScannerArg, repoArg] = MockedCodeDiscoveryService.mock.calls[0];
    expect(pidScannerArg).toBeInstanceOf(MockedObdPidScanner);
    expect(didScannerArg).toBeInstanceOf(MockedUdsDidScanner);
    expect(repoArg).toBe(discoveryRepository);
  });

  it('calls discover with { vehicleId: LOCAL_VEHICLE_ID, onProgress } and returns its result unchanged', async () => {
    const result = await runDiscovery(fakeSession, onProgress);

    expect(MockedCodeDiscoveryService.prototype.discover).toHaveBeenCalledWith({
      vehicleId: LOCAL_VEHICLE_ID,
      onProgress
    });
    expect(result).toBe(fakeReport);
  });
});

/**
 * Review 0033: lo que runDiscovery inyecta a los escáneres va envuelto para
 * pasar por el mutex de transporte compartido de sensor_reader (contrato
 * 0033 §2 — slot único `pendingChunk` del pipe). Se captura el connector
 * envuelto desde el constructor automockeado de ObdPidScanner y se verifica
 * el orden real: con el mutex ocupado por una lectura pendiente, el send()
 * del discovery NO toca el transporte hasta que esa lectura resuelve.
 * (Regla del mutex compartido: todo pendiente se resuelve dentro del test.)
 */
describe('runDiscovery — wrappers de transporte sobre el mutex compartido (Review 0033)', () => {
  const onProgress = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (MockedCodeDiscoveryService.prototype.discover as jest.Mock).mockResolvedValue(
      { id: 'fake-report' } as unknown as DiscoveryReport
    );
  });

  it('con el mutex ocupado, el send() del connector envuelto espera a que la lectura pendiente resuelva', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Ocupa el mutex compartido (misma cola que readSensor/readCode).
    const pending = enqueueTransportOp(() => gate);

    const sendMock = jest.fn().mockResolvedValue(Buffer.from([0x41, 0x00, 0x00, 0x00, 0x00, 0x01]));
    const session = {
      connector: { send: sendMock },
      handler: { id: 'handler' }
    } as unknown as VgateStack;
    await runDiscovery(session, onProgress);

    const wrappedConnector = MockedObdPidScanner.mock.calls[0][0];
    const sendPromise = wrappedConnector.send(Buffer.from([0x01, 0x00]));

    await Promise.resolve();
    await Promise.resolve();
    expect(sendMock).not.toHaveBeenCalled(); // en cola, no en vuelo

    release();
    await sendPromise;
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(Buffer.from([0x01, 0x00]));
    await pending;
  });
});
