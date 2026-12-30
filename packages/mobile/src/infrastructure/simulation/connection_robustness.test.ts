/**
 * Audit 2026-11-29, block A - robust connection over the real stack
 * (connector + UDSHandler + supervisor) and the ECU simulator:
 *  C1: the ECU rejects 10 03 → it still connects, mode 01 works and the DIDs
 *      are requested in the default session; with 10 03 accepted there is TesterPresent.
 *  C2: link drop → in-flight request rejected, store «connecting»,
 *      reconnection with backoff and back to «connected» (or «disconnected» on giving up).
 */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));
jest.mock('react-native-ble-plx', () => ({ BleManager: jest.fn() }));

import { createVgateStack, type VgateStack } from '@/infrastructure/ble/vgate_stack';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { useDeviceStore } from '@/store/device_store';
import { establishSession } from '@/services/connection_session';
import { ensureConnectionSupervisor, isSupervisorReconnecting, releaseConnection, stopConnectionSupervisor } from '@/services/connection_supervisor';
import { SimulatedEcuPipe, type SimulatedEcuOptions } from './simulated_ecu_pipe';
import type { TransportRunner } from '@/infrastructure/uds_handler';

const ADDRESS = 'SIM:healthy';

function simStack(options: SimulatedEcuOptions = {}): { pipe: SimulatedEcuPipe; factory: () => VgateStack } {
  const pipe = new SimulatedEcuPipe('healthy', { latencyMs: 0, ...options });
  return { pipe, factory: () => createVgateStack(undefined, () => pipe) };
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

/** Real time: lets the reconnection run (several requests to the simulator). */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 50));

afterEach(() => {
  stopConnectionSupervisor();
  useDeviceStore.setState({ activeSession: null, connectionStatus: 'disconnected' });
  jest.useRealTimers();
});

describe('C1 - connection without depending on the extended UDS session', () => {
  it('ECU that rejects 10 03: connects, reads mode 01 and requests DIDs in the default session', async () => {
    const { pipe, factory } = simStack({ rejectExtendedSession: true });
    const stack = await establishSession(ADDRESS, factory);

    expect(pipe.requests).not.toContain('1003'); // conectar no abre UDS
    const rpm = await stack.connector.send(Buffer.from([0x01, 0x0c]));
    expect(rpm[0]).toBe(0x41);

    // Manufacturer DID: the simulator answers NRC 31; what matters is that it got requested.
    await expect(stack.handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
    expect(stack.handler.sessionState()).toBe('default');
    const i1003 = pipe.requests.indexOf('1003');
    expect(i1003).toBeGreaterThanOrEqual(0);
    expect(pipe.requests.slice(i1003 + 1).some((r) => r.startsWith('22'))).toBe(true);

    // Does not retry 10 03 on every read.
    await expect(stack.handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
    expect(pipe.requests.filter((r) => r === '1003')).toHaveLength(1);
  });

  it('ECU that accepts 10 03: on-demand extended session and periodic TesterPresent through the runner', async () => {
    jest.useFakeTimers();
    const { pipe, factory } = simStack();
    const stack = factory();
    await stack.connector.connect(ADDRESS);
    const runner = jest.fn((op: () => Promise<unknown>) => op()) as unknown as TransportRunner & jest.Mock;
    stack.handler.setKeepAliveRunner(runner);

    await expect(stack.handler.ensureSession()).resolves.toBe('extended');
    expect(pipe.requests).not.toContain('3E00');

    jest.advanceTimersByTime(2000);
    await flush();
    expect(runner).toHaveBeenCalledTimes(1);
    expect(pipe.requests).toContain('3E00');

    await stack.handler.closeSession();
    const sent = pipe.requests.length;
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(pipe.requests.length).toBe(sent); // no keep-alive after closing
  });

  it('a failing TesterPresent marks the session as closed (it will reopen on the next read)', async () => {
    jest.useFakeTimers();
    const { factory } = simStack();
    const stack = factory();
    await stack.connector.connect(ADDRESS);
    stack.handler.setKeepAliveRunner(() => Promise.reject(new Error('NO DATA')));
    await stack.handler.ensureSession();

    jest.advanceTimersByTime(2000);
    await flush();
    expect(stack.handler.sessionState()).toBe('none');
  });

  it('a link failure when opening the session propagates (not confused with a rejection)', async () => {
    const { pipe, factory } = simStack();
    const stack = factory();
    await stack.connector.connect(ADDRESS);
    pipe.simulateLinkLoss();
    await expect(stack.handler.ensureSession()).rejects.toBeInstanceOf(ConnectionError);
    expect(stack.handler.sessionState()).toBe('none');
  });
});

describe('C2 - link drop and reconnection', () => {
  async function connectedSession(
    reconnect: (address: string) => Promise<VgateStack>,
    backoffMs: number[] = [10, 20, 40]
  ): Promise<{ pipe: SimulatedEcuPipe; stack: VgateStack; sleep: jest.Mock }> {
    const sleep = jest.fn(async () => undefined);
    ensureConnectionSupervisor({ reconnect, sleep, backoffMs });
    const { pipe, factory } = simStack({ latencyMs: 5 });
    const stack = await establishSession(ADDRESS, factory);
    useDeviceStore.setState({ activeSession: stack, connectionStatus: 'connected' });
    return { pipe, stack, sleep };
  }

  it('rejects the in-flight request, moves to «connecting» and reconnects with backoff', async () => {
    const next = simStack();
    const reconnect = jest
      .fn<Promise<VgateStack>, [string]>()
      .mockRejectedValueOnce(new ConnectionError('adaptador apagado'))
      .mockImplementationOnce((address) => establishSession(address, next.factory));
    const { pipe, stack, sleep } = await connectedSession(reconnect);

    const inFlight = stack.connector.send(Buffer.from([0x01, 0x0c]));
    pipe.simulateLinkLoss();
    expect(useDeviceStore.getState().activeSession).toBeNull();
    expect(useDeviceStore.getState().connectionStatus).toBe('connecting');
    expect(isSupervisorReconnecting()).toBe(true);
    await expect(inFlight).rejects.toBeInstanceOf(ConnectionError);
    expect(stack.connector.isConnected()).toBe(false);

    await settle();
    expect(reconnect).toHaveBeenCalledTimes(2);
    expect(reconnect).toHaveBeenCalledWith(ADDRESS);
    expect(sleep.mock.calls.map((c) => (c as unknown[])[0])).toEqual([10, 20]);
    const store = useDeviceStore.getState();
    expect(store.connectionStatus).toBe('connected');
    expect(store.activeSession).not.toBeNull();
    expect(store.activeSession).not.toBe(stack);
    expect(isSupervisorReconnecting()).toBe(false);
  });

  it('gives up after exhausting the backoff and leaves the state at «disconnected»', async () => {
    const reconnect = jest.fn(async (): Promise<VgateStack> => {
      throw new ConnectionError('sin adaptador');
    });
    const { pipe } = await connectedSession(reconnect);

    pipe.simulateLinkLoss();
    await settle();
    expect(reconnect).toHaveBeenCalledTimes(3);
    expect(isSupervisorReconnecting()).toBe(false);
    expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
    expect(useDeviceStore.getState().activeSession).toBeNull();
  });

  it('a manual connection during the backoff cancels the automatic reconnection', async () => {
    let release: () => void = () => undefined;
    const sleep = jest.fn(
      () =>
        new Promise<void>((r) => {
          release = r;
        })
    );
    const reconnect = jest.fn<Promise<VgateStack>, [string]>();
    ensureConnectionSupervisor({ reconnect, sleep, backoffMs: [10] });
    const first = simStack();
    const stack = await establishSession(ADDRESS, first.factory);
    useDeviceStore.setState({ activeSession: stack, connectionStatus: 'connected' });

    first.pipe.simulateLinkLoss();
    const manual = await establishSession(ADDRESS, simStack().factory);
    useDeviceStore.setState({ activeSession: manual, connectionStatus: 'connected' });
    expect(isSupervisorReconnecting()).toBe(false);
    release();
    await settle();
    expect(reconnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().activeSession).toBe(manual);
  });

  it('during a trip it keeps trying at the slow pace after the backoff, and stops once the trip ends', async () => {
    let failuresLeft = 6;
    let trip = true;
    const reconnect = jest.fn(async (address: string): Promise<VgateStack> => {
      if (failuresLeft-- > 0) throw new ConnectionError('sin adaptador');
      return establishSession(address, simStack().factory);
    });
    const sleep = jest.fn(async () => undefined);
    ensureConnectionSupervisor({ reconnect, sleep, backoffMs: [10, 20], tripRetryMs: 45, isTripActive: () => trip });
    const first = simStack();
    useDeviceStore.setState({ activeSession: await establishSession(ADDRESS, first.factory), connectionStatus: 'connected' });

    first.pipe.simulateLinkLoss();
    expect(useDeviceStore.getState().reconnecting).toBe(true);
    await settle();
    expect(sleep.mock.calls.map((c) => (c as unknown[])[0])).toEqual([10, 20, 45, 45, 45, 45, 45]);
    expect(useDeviceStore.getState()).toMatchObject({ connectionStatus: 'connected', reconnecting: false });

    // Second drop: the trip ends (auto-stop) while the adapter is still away.
    failuresLeft = Infinity;
    reconnect.mockClear();
    sleep.mockImplementation(async () => {
      if (reconnect.mock.calls.length === 4) trip = false;
      return undefined;
    });
    await useDeviceStore.getState().activeSession?.connector.disconnect();
    const second = simStack();
    useDeviceStore.setState({ activeSession: await establishSession(ADDRESS, second.factory), connectionStatus: 'connected' });
    second.pipe.simulateLinkLoss();
    await settle();
    expect(reconnect).toHaveBeenCalledTimes(4);
    expect(useDeviceStore.getState()).toMatchObject({ connectionStatus: 'disconnected', reconnecting: false });
  });

  it('releaseConnection waits for the attempt in flight, drops its link and stops the retries', async () => {
    let finish: () => void = () => undefined;
    const late = simStack();
    const reconnect = jest.fn(async (address: string): Promise<VgateStack> => {
      await new Promise<void>((r) => {
        finish = r;
      });
      return establishSession(address, late.factory);
    });
    const { pipe } = await connectedSession(reconnect);
    pipe.simulateLinkLoss();
    await flush();
    expect(reconnect).toHaveBeenCalledTimes(1);

    let released = false;
    const release = releaseConnection().then(() => {
      released = true;
    });
    await flush();
    expect(isSupervisorReconnecting()).toBe(false);
    expect(released).toBe(false); // two links to the same adapter must never be opened at once
    finish();
    await release;
    await settle();
    expect(late.pipe.isOpen()).toBe(false);
    expect(useDeviceStore.getState().activeSession).toBeNull();
    expect(reconnect).toHaveBeenCalledTimes(1);
  });

  it('releaseConnection closes the live session without triggering a reconnection', async () => {
    const reconnect = jest.fn<Promise<VgateStack>, [string]>();
    const { pipe } = await connectedSession(reconnect);
    await releaseConnection();
    await settle();
    expect(pipe.isOpen()).toBe(false);
    expect(useDeviceStore.getState().activeSession).toBeNull();
    expect(reconnect).not.toHaveBeenCalled();
  });

  it('a requested disconnect() does not trigger reconnection', async () => {
    const reconnect = jest.fn<Promise<VgateStack>, [string]>();
    const { stack } = await connectedSession(reconnect);
    await stack.connector.disconnect();
    await settle();
    expect(reconnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().connectionStatus).toBe('connected');
  });
});
