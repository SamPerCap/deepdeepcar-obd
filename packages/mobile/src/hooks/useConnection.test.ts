/**
 * SPEC 0026 (§3.4) — useConnection REWRITE. The connection stack changes from
 * BLEScanner.connect() (raw GATT) to establishSession()/createVgateStack()
 * (full ELM327+UDS stack, opening an 'extended' UDS session). The mount
 * behaviour (auto-reconnect on mount + `cancelled` guard) and the public
 * `{ error, reconnect }` shape are preserved byte-for-byte per contract.
 *
 * SPEC 0029 (contract §3.4/§0) — runReconnect is now instrumented with
 * logInfo/logWarn/logError. `@/lib/logger` is mocked (the real SQLite-backed
 * logger is unsafe to exercise unmocked here — see contract §0) so CA4 can
 * assert the logger is called with the right tag/level.
 */
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useDeviceStore } from '@/store/device_store';

const mockConnect = jest.fn();
const mockOpenSession = jest.fn();
const mockDisconnect = jest.fn();
// SPEC 0044: establishSession picks the pipe via selectPipeFactory (reads SQLite settings) — here, real pipe.
jest.mock('@/services/session_pipe_selector', () => ({
  DEMO_ADDRESS: 'DEMO',
  selectPipeFactory: jest.fn(async () => (createReal: () => unknown) => createReal())
}));

jest.mock('@/infrastructure/ble/vgate_stack', () => ({
  createVgateStack: () => ({
    connector: { connect: mockConnect, disconnect: mockDisconnect, sendAllEcu: jest.fn(async () => [{ ecu: '7E8', data: Buffer.from('410018000000', 'hex') }]), send: jest.fn(async () => Buffer.from('410018000000', 'hex')) },
    handler: { openSession: mockOpenSession, readDataByIdentifier: jest.fn(), setKeepAliveRunner: jest.fn() }
  })
}));

const mockGetSavedDevices = jest.fn();
const mockReconnectDevice = jest.fn();
jest.mock('@/services/device_repository', () => ({
  getSavedDevices: (...a: unknown[]) => mockGetSavedDevices(...a),
  reconnectDevice: (...a: unknown[]) => mockReconnectDevice(...a)
}));

jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

import { useConnection } from './useConnection';
import * as supervisor from '@/services/connection_supervisor';
import { logInfo, logWarn, logError } from '@/lib/logger';

describe('useConnection (SPEC 0026 — unified BLE+UDS session)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
    mockDisconnect.mockResolvedValue(undefined);
    mockReconnectDevice.mockResolvedValue(null);
    useDeviceStore.setState({
      connectionStatus: 'disconnected',
      connectedDeviceName: null,
      devices: [],
      selectedDevice: null,
      isConnecting: false,
      activeSession: null
    });
  });

  it('reconnects to the most recently used saved device via the full ELM327/UDS stack', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    });
    expect(mockOpenSession).not.toHaveBeenCalled(); // audit C1: UDS is opened on demand, not on connect
  });

  it('sets connectionStatus to "connecting" while establishSession is in flight', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);
    let resolveOpenSession: () => void = () => undefined;
    mockConnect.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveOpenSession = resolve;
        })
    );

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(useDeviceStore.getState().connectionStatus).toBe('connecting');
    });

    resolveOpenSession();
  });

  it('sets connectionStatus to "connected" and stores a non-null activeSession on success (CA1)', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(useDeviceStore.getState().connectionStatus).toBe('connected');
    });
    expect(useDeviceStore.getState().connectedDeviceName).toBe('Vgate iCar Pro');
    expect(useDeviceStore.getState().activeSession).not.toBeNull();
    expect(useDeviceStore.getState().activeSession?.handler.openSession).toBeDefined();
  });

  it('bumps recency via reconnectDevice() (fire-and-forget) on a successful reconnect', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(mockReconnectDevice).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    });
  });

  it('sets connectionStatus to "disconnected" and does not attempt a connection when there is no saved device', async () => {
    mockGetSavedDevices.mockResolvedValue([]);

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(mockGetSavedDevices).toHaveBeenCalledTimes(1);
    });
    expect(mockConnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
  });

  it('falls back to "disconnected" + null activeSession and surfaces an error when connect() fails', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);
    mockConnect.mockRejectedValue(new Error('Device offline'));

    const { result } = renderHook(() => useConnection());

    await waitFor(() => {
      expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
    });
    expect(useDeviceStore.getState().activeSession).toBeNull();
    expect(result.current.error).toBeDefined();
  });

  it('does not attempt reconnection when the saved-devices lookup itself fails', async () => {
    mockGetSavedDevices.mockRejectedValue(new Error('SQLite error'));

    renderHook(() => useConnection());

    await waitFor(() => {
      expect(mockGetSavedDevices).toHaveBeenCalledTimes(1);
    });
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('keeps a live session when the screen is created again (Back button during a trip)', async () => {
    mockGetSavedDevices.mockResolvedValue([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
    ]);
    const first = renderHook(() => useConnection());
    await waitFor(() => expect(useDeviceStore.getState().connectionStatus).toBe('connected'));
    const session = useDeviceStore.getState().activeSession;
    first.unmount();

    const second = renderHook(() => useConnection());
    await act(async () => undefined);

    expect(mockGetSavedDevices).toHaveBeenCalledTimes(1);
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockDisconnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().activeSession).toBe(session);
    expect(useDeviceStore.getState().connectionStatus).toBe('connected');

    await act(() => second.result.current.reconnect()); // the explicit button still connects
    expect(mockConnect).toHaveBeenCalledTimes(2);
    expect(mockDisconnect).toHaveBeenCalledTimes(1); // the previous session is closed first
  });

  it('does not compete with the supervisor while it restores a dropped link', async () => {
    const spy = jest.spyOn(supervisor, 'isSupervisorReconnecting').mockReturnValue(true);
    useDeviceStore.setState({ connectionStatus: 'connecting' });

    renderHook(() => useConnection());
    await act(async () => undefined);

    expect(mockGetSavedDevices).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().connectionStatus).toBe('connecting');
    spy.mockRestore();
  });

  describe('CA4: structured logging (SPEC 0029)', () => {
    it('logs logInfo with tag "useConnection" on a successful reconnect', async () => {
      mockGetSavedDevices.mockResolvedValue([
        { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
      ]);

      renderHook(() => useConnection());

      await waitFor(() => {
        expect(useDeviceStore.getState().connectionStatus).toBe('connected');
      });
      expect(logInfo).toHaveBeenCalledWith('useConnection', expect.any(String), expect.any(Object));
      expect(logError).not.toHaveBeenCalled();
    });

    it('logs logError with tag "useConnection" when the connection attempt fails', async () => {
      mockGetSavedDevices.mockResolvedValue([
        { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 100 }
      ]);
      mockConnect.mockRejectedValue(new Error('Device offline'));

      renderHook(() => useConnection());

      await waitFor(() => {
        expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
      });
      expect(logError).toHaveBeenCalledWith('useConnection', expect.stringContaining('failed'), expect.any(Object));
    });

    it('logs logWarn with tag "useConnection" when the saved-devices lookup fails', async () => {
      mockGetSavedDevices.mockRejectedValue(new Error('SQLite error'));

      renderHook(() => useConnection());

      await waitFor(() => {
        expect(mockGetSavedDevices).toHaveBeenCalledTimes(1);
      });
      expect(logWarn).toHaveBeenCalledWith('useConnection', expect.any(String), expect.any(Object));
    });

    it('logs logInfo with tag "useConnection" when there is no saved device to reconnect to', async () => {
      mockGetSavedDevices.mockResolvedValue([]);

      renderHook(() => useConnection());

      await waitFor(() => {
        expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
      });
      expect(logInfo).toHaveBeenCalledWith('useConnection', expect.any(String));
    });
  });
});
