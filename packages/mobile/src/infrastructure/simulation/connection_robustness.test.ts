/**
 * Auditoría 2026-11-29, bloque A — conexión robusta sobre la pila real
 * (connector + UDSHandler + supervisor) y el simulador de ECU:
 *  C1: la ECU rechaza 10 03 → se conecta igual, el modo 01 funciona y los DIDs
 *      se piden en sesión por defecto; con 10 03 aceptada hay TesterPresent.
 *  C2: corte del enlace → petición en vuelo rechazada, store «connecting»,
 *      reconexión con backoff y vuelta a «connected» (o «disconnected» al rendirse).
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
import { ensureConnectionSupervisor, stopConnectionSupervisor } from '@/services/connection_supervisor';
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

/** Tiempo real: deja correr la reconexión (varias peticiones al simulador). */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 50));

afterEach(() => {
  stopConnectionSupervisor();
  useDeviceStore.setState({ activeSession: null, connectionStatus: 'disconnected' });
  jest.useRealTimers();
});

describe('C1 — conexión sin depender de la sesión UDS extendida', () => {
  it('ECU que rechaza 10 03: conecta, lee modo 01 y pide DIDs en sesión por defecto', async () => {
    const { pipe, factory } = simStack({ rejectExtendedSession: true });
    const stack = await establishSession(ADDRESS, factory);

    expect(pipe.requests).not.toContain('1003'); // conectar no abre UDS
    const rpm = await stack.connector.send(Buffer.from([0x01, 0x0c]));
    expect(rpm[0]).toBe(0x41);

    // DID de fabricante: el simulador responde NRC 31; lo importante es que se llegó a pedir.
    await expect(stack.handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
    expect(stack.handler.sessionState()).toBe('default');
    const i1003 = pipe.requests.indexOf('1003');
    expect(i1003).toBeGreaterThanOrEqual(0);
    expect(pipe.requests.slice(i1003 + 1).some((r) => r.startsWith('22'))).toBe(true);

    // No reintenta 10 03 en cada lectura.
    await expect(stack.handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
    expect(pipe.requests.filter((r) => r === '1003')).toHaveLength(1);
  });

  it('ECU que acepta 10 03: sesión extendida bajo demanda y TesterPresent periódico por el runner', async () => {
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
    expect(pipe.requests.length).toBe(sent); // sin keep-alive tras cerrar
  });

  it('TesterPresent que falla marca la sesión como cerrada (se reabrirá en la siguiente lectura)', async () => {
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

  it('un fallo de enlace al abrir la sesión se propaga (no se confunde con un rechazo)', async () => {
    const { pipe, factory } = simStack();
    const stack = factory();
    await stack.connector.connect(ADDRESS);
    pipe.simulateLinkLoss();
    await expect(stack.handler.ensureSession()).rejects.toBeInstanceOf(ConnectionError);
    expect(stack.handler.sessionState()).toBe('none');
  });
});

describe('C2 — corte del enlace y reconexión', () => {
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

  it('rechaza la petición en vuelo, pasa a «connecting» y reconecta con backoff', async () => {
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
  });

  it('se rinde tras agotar el backoff y deja el estado en «disconnected»', async () => {
    const reconnect = jest.fn(async (): Promise<VgateStack> => {
      throw new ConnectionError('sin adaptador');
    });
    const { pipe } = await connectedSession(reconnect);

    pipe.simulateLinkLoss();
    await settle();
    expect(reconnect).toHaveBeenCalledTimes(3);
    expect(useDeviceStore.getState().connectionStatus).toBe('disconnected');
    expect(useDeviceStore.getState().activeSession).toBeNull();
  });

  it('una conexión manual durante el backoff cancela la reconexión automática', async () => {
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
    release();
    await settle();
    expect(reconnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().activeSession).toBe(manual);
  });

  it('un disconnect() pedido no dispara la reconexión', async () => {
    const reconnect = jest.fn<Promise<VgateStack>, [string]>();
    const { stack } = await connectedSession(reconnect);
    await stack.connector.disconnect();
    await settle();
    expect(reconnect).not.toHaveBeenCalled();
    expect(useDeviceStore.getState().connectionStatus).toBe('connected');
  });
});
