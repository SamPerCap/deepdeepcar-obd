/** SPEC 0065 — sweep controller: timers, single run, cancel, errors to the store (§12). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn() }));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));
const mockSaved: unknown[] = [];
jest.mock('@/services/did_sweep_repository', () => ({
  loadSweepProgress: jest.fn(async () => []),
  saveSweepChunk: jest.fn(async (r: unknown) => void mockSaved.push(r))
}));

import { abortableSleep, cancelDidSweep, isDidSweepRunning, startDidSweep, sweepPorts } from '@/services/did_sweep_runner';
import { useDidSweepStore } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { SimulatedEcuPipe } from '@/infrastructure/simulation/simulated_ecu_pipe';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

describe('abortableSleep', () => {
  afterEach(() => jest.useRealTimers());

  it('resolves after the delay, or at once on abort, leaving no timer behind', async () => {
    jest.useFakeTimers();
    const c = new AbortController();
    let done = false;
    const p = abortableSleep(1000, c.signal).then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    c.abort();
    await p;
    expect(done).toBe(true);
    expect(jest.getTimerCount()).toBe(0);
    await abortableSleep(5, c.signal); // already aborted: immediate
    const q = abortableSleep(10);
    jest.advanceTimersByTime(10);
    await q;
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('startDidSweep', () => {
  let stack: VgateStack | null = null;
  afterEach(() => {
    if (stack) disposeEcuSessions(stack);
    useDeviceStore.setState({ activeSession: null });
  });

  it('without a session: Spanish message in the store, nothing running', async () => {
    useDeviceStore.setState({ activeSession: null });
    expect(await startDidSweep(['714'])).toBeNull();
    expect(useDidSweepStore.getState().running).toBe(false);
    expect(useDidSweepStore.getState().message).toMatch(/Seguirá donde se quedó/);
    expect(isDidSweepRunning()).toBe(false);
  });

  it('runs once at a time, can be cancelled and leaves a resumable message', async () => {
    const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 1 });
    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect('SIM:vag_gateway');
    stack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
    useDeviceStore.setState({ activeSession: stack });
    const first = startDidSweep(['714']);
    expect(await startDidSweep(['714'])).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(isDidSweepRunning()).toBe(true);
    cancelDidSweep('user');
    const result = await first;
    expect(result?.cancelled).toBe(true);
    expect(isDidSweepRunning()).toBe(false);
    expect(useDidSweepStore.getState()).toMatchObject({ running: false, message: expect.stringMatching(/pausa/) });
    expect(mockSaved.length).toBeGreaterThan(0);
  });
});

describe('unit sessions of the sweep', () => {
  afterEach(() => jest.useRealTimers());

  it('closing a unit session stops its TesterPresent', async () => {
    jest.useFakeTimers();
    const sent: string[] = [];
    const connector = {
      isConnected: () => true, msSinceRead: () => null,
      send: async (data: Buffer, target?: string) => {
        sent.push(`${data.toString('hex')}@${target}`);
        return Buffer.from([data[0] + 0x40, data[1]]);
      }
    };
    const stack = { connector } as unknown as VgateStack;
    const ports = sweepPorts(stack, async () => undefined);
    try {
      expect(await ports.openExtendedSession('714')).toBe(true);
      await jest.advanceTimersByTimeAsync(2_000);
      await ports.closeExtendedSession('714');
      await jest.advanceTimersByTimeAsync(20_000);
      expect(sent).toEqual(['1003@714', '3e00@714', '1001@714']);
      expect(ports.sessionOf('714')).toBe('01');
    } finally {
      disposeEcuSessions(stack);
    }
  });
});
