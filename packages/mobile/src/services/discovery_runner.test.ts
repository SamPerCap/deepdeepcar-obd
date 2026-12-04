/**
 * SPEC 0028 (contract §6.1) — discovery_runner.ts: thin seam between
 * SettingsScreen and the ported domain logic. Verifies `runDiscovery`
 * constructs a fresh ObdPidScanner(session.connector) +
 * UdsDidScanner(session.connector) + the discoveryRepository singleton, wires
 * them into a CodeDiscoveryService, and calls `discover` with
 * `discoverAll` (SPEC 0057), returning the engine report. All 3 collaborators are automocked so this is a pure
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
    (MockedCodeDiscoveryService.prototype.discoverAll as jest.Mock).mockResolvedValue([fakeReport, { id: 'tcm' }]);
  });

  it('builds the discovery stack: ObdPidScanner(connector), UdsDidScanner(connector), discoveryRepository', async () => {
    await runDiscovery(fakeSession, onProgress);

    expect(MockedObdPidScanner).toHaveBeenCalledTimes(1);
    expect(MockedObdPidScanner).toHaveBeenCalledWith(fakeSession.connector);
    expect(MockedUdsDidScanner).toHaveBeenCalledTimes(1);
    expect(MockedUdsDidScanner).toHaveBeenCalledWith(fakeSession.connector);
    // SPEC 0057: one DID scanner serves every ECU (it addresses each request itself).

    expect(MockedCodeDiscoveryService).toHaveBeenCalledTimes(1);
    const [pidScannerArg, didScannerArg, repoArg] = MockedCodeDiscoveryService.mock.calls[0];
    expect(pidScannerArg).toBeInstanceOf(MockedObdPidScanner);
    expect(didScannerArg).toBeInstanceOf(MockedUdsDidScanner);
    expect(repoArg).toBe(discoveryRepository);
    // SPEC 0059: the engine also probes the catalog DIDs (OBDb + VAG) by id.
    const catalogDids = MockedCodeDiscoveryService.mock.calls[0][3];
    expect(catalogDids).toEqual(expect.arrayContaining([0x24fc, 0x11bd, 0x14cb, 0x0093]));
  });

  it('calls discoverAll (SPEC 0057, every ECU) and returns the engine report', async () => {
    const result = await runDiscovery(fakeSession, onProgress);

    expect(MockedCodeDiscoveryService.prototype.discoverAll).toHaveBeenCalledWith(
      expect.objectContaining({ vehicleId: LOCAL_VEHICLE_ID, onProgress })
    );
    const input = (MockedCodeDiscoveryService.prototype.discoverAll as jest.Mock).mock.calls[0][0];
    expect(typeof input.presence.isPresent).toBe('function');
    expect(input.scannerFor('7E1')).toBeInstanceOf(MockedUdsDidScanner);
    expect(result).toBe(fakeReport);
  });
});

/**
 * Review 0033: what runDiscovery injects into the scanners is wrapped to
 * go through the shared transport mutex of sensor_reader (contract
 * 0033 §2 — single `pendingChunk` slot of the pipe). The wrapped connector is captured
 * from the automocked ObdPidScanner constructor and the real order is verified:
 * with the mutex held by a pending read, the discovery's send()
 * does NOT touch the transport until that read resolves.
 * (Shared mutex rule: everything pending is resolved inside the test.)
 */
describe('runDiscovery — transport wrappers over the shared mutex (Review 0033)', () => {
  const onProgress = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (MockedCodeDiscoveryService.prototype.discoverAll as jest.Mock).mockResolvedValue([
      { id: 'fake-report' } as unknown as DiscoveryReport
    ]);
  });

  it('with the mutex busy, send() of the wrapped connector waits for the pending read to resolve', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Occupies the shared mutex (same queue as readSensor/readCode).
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
    expect(sendMock).not.toHaveBeenCalled(); // queued, not in flight

    release();
    await sendPromise;
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(sendMock).toHaveBeenCalledWith(Buffer.from([0x01, 0x00]));
    await pending;
  });
});
