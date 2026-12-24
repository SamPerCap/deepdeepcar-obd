import type { IDeviceConnector } from '@/core/interfaces/device_connector';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { UDSHandler, type TransportRunner } from '@/infrastructure/uds_handler';

/** Answers 10 xx and 3E 00 positively and records every request. */
function fakeConnector(sent: string[]): IDeviceConnector {
  return {
    connect: async () => undefined,
    disconnect: async () => undefined,
    isConnected: () => true,
    send: async (data: Buffer) => {
      sent.push(data.toString('hex'));
      return Buffer.from([data[0] + 0x40, data[1]]);
    }
  };
}

const handler = (sent: string[], runner: TransportRunner): UDSHandler => {
  const h = new UDSHandler(fakeConnector(sent), new MapDidCodec(defaultDidMap()));
  h.setKeepAliveRunner(runner);
  return h;
};

describe('UDSHandler keep-alive', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('does not queue another TesterPresent while one is still waiting for the bus', async () => {
    const waiting: Array<() => void> = [];
    const runner: TransportRunner = (op) => new Promise((resolve, reject) => waiting.push(() => void op().then(resolve, reject)));
    const h = handler([], runner);
    await h.openSession('extended');

    await jest.advanceTimersByTimeAsync(10_000);
    expect(waiting).toHaveLength(1);

    waiting[0]();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(waiting).toHaveLength(2);
    h.dispose();
  });

  it('a TesterPresent that was queued before the session closed is not sent', async () => {
    const sent: string[] = [];
    const waiting: Array<() => Promise<unknown>> = [];
    const runner: TransportRunner = (op) => new Promise((resolve, reject) => waiting.push(() => op().then(resolve, reject)));
    const h = handler(sent, runner);
    await h.openSession('extended');
    await jest.advanceTimersByTimeAsync(2_000);

    await h.closeSession();
    await waiting[0]();

    expect(sent).toEqual(['1003', '1001']);
  });
});

describe('UDSHandler keep-alive: only while the session is needed', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** A connector that knows when its ECU last answered a DID read. */
  const tracked = (sent: string[]) => {
    const state = { lastReadAt: null as number | null };
    const connector: IDeviceConnector = { ...fakeConnector(sent), msSinceRead: () => (state.lastReadAt === null ? null : Date.now() - state.lastReadAt) };
    const h = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
    h.setKeepAliveRunner((op) => op());
    return { h, state };
  };

  it('sends no TesterPresent while DID reads keep the session alive', async () => {
    const sent: string[] = [];
    const { h, state } = tracked(sent);
    await h.openSession('extended');
    for (let i = 0; i < 60; i++) {
      state.lastReadAt = Date.now();
      await jest.advanceTimersByTimeAsync(1_000);
    }
    expect(sent).toEqual(['1003']);
    expect(h.sessionState()).toBe('extended');
    h.dispose();
  });

  it('keeps the session through a short pause, never leaving it more than 5 s without traffic', async () => {
    const sent: string[] = [];
    const { h, state } = tracked(sent);
    await h.openSession('extended');
    state.lastReadAt = Date.now();
    await jest.advanceTimersByTimeAsync(4_000);
    expect(sent).toEqual(['1003', '3e00', '3e00']);
    h.dispose();
  });

  it('lets the session lapse once nothing has read through it for 30 s', async () => {
    const sent: string[] = [];
    const { h } = tracked(sent);
    await h.openSession('extended');
    await jest.advanceTimersByTimeAsync(60_000);
    expect(h.sessionState()).toBe('none');
    expect(sent.filter((c) => c === '3e00')).toHaveLength(14);
  });
});
