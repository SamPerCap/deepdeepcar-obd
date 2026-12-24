/** SPEC 0070 RF2 — physical OBD requests, the response-count hint and the response-pending guard. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { Elm327DeviceConnector, DEFAULT_ELM327_OPTIONS } from './elm327_device_connector';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';

function harness(replies: string[]) {
  const sent: string[] = [];
  const queue = [...replies];
  const writeAndRead = jest.fn(async (data: Buffer): Promise<Buffer> => {
    const cmd = data.toString('ascii').replace(/\r/g, '');
    sent.push(cmd);
    if (cmd.startsWith('AT')) return Buffer.from('OK\r\r>');
    return Buffer.from(`${queue.shift() ?? 'NO DATA'}\r\r>`);
  });
  const drain = jest.fn(async () => undefined);
  const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain };
  const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);
  return {
    connector,
    drain,
    sent,
    async connect() {
      await connector.connect('AA');
      sent.length = 0;
      drain.mockClear();
    }
  };
}

describe('Elm327DeviceConnector send options (SPEC 0070)', () => {
  it('physical: mode 01 stays on 7E0 (no ATSH7DF) and returns the engine answer', async () => {
    const h = harness(['7E803410D32AAAAAAAA']);
    await h.connect();
    const out = await h.connector.send(Buffer.from([0x01, 0x0d]), undefined, { physical: true });
    expect(out).toEqual(Buffer.from([0x41, 0x0d, 0x32]));
    expect(h.sent).toEqual(['010D']);
  });

  it('without the option mode 01 still goes functional (callers with two arguments unchanged)', async () => {
    const h = harness(['7E8044 10D32AAAAAAAA'.replace(/ /g, '')]);
    await h.connect();
    await h.connector.send(Buffer.from([0x01, 0x0d])).catch(() => undefined);
    expect(h.sent[0]).toBe('ATSH7DF');
  });

  it('responses: appends the hint digit in hex', async () => {
    const h = harness(['7E8064 10C1AF80D32AAAA'.replace(/ /g, '')]);
    await h.connect();
    await h.connector.send(Buffer.from([0x01, 0x0c, 0x0d]), undefined, { physical: true, responses: 12 });
    expect(h.sent).toEqual(['010C0DC']);
  });

  it('rejects a hint outside 1-15 before touching the bus', async () => {
    const h = harness([]);
    await h.connect();
    await expect(h.connector.send(Buffer.from([0x01, 0x0c]), undefined, { responses: 16 })).rejects.toBeInstanceOf(RangeError);
    await expect(h.connector.send(Buffer.from([0x01, 0x0c]), undefined, { responses: 0 })).rejects.toBeInstanceOf(RangeError);
    expect(h.sent).toEqual([]);
  });

  it('a hinted request that stopped at «response pending» is drained and re-sent without the hint', async () => {
    const h = harness(['7E8037F2278AAAAAAAA', '7E8056211BD0E00AAAA']);
    await h.connect();
    const out = await h.connector.send(Buffer.from([0x22, 0x11, 0xbd]), undefined, { responses: 1 });
    expect(out).toEqual(Buffer.from([0x62, 0x11, 0xbd, 0x0e, 0x00]));
    expect(h.sent).toEqual(['2211BD1', '2211BD']);
    expect(h.drain).toHaveBeenCalledTimes(1);
  });

  it('a response-pending answer without a hint is left alone (codec behaviour unchanged)', async () => {
    const h = harness(['7E8037F2278AAAAAAAA']);
    await h.connect();
    const out = await h.connector.send(Buffer.from([0x22, 0x11, 0xbd]));
    expect(out).toEqual(Buffer.from([0x7f, 0x22, 0x78]));
    expect(h.sent).toEqual(['2211BD']);
  });
});

describe('Elm327DeviceConnector: a hint that turns out too small', () => {
  it('the retry drops the hint, so a longer answer than last time is still read whole', async () => {
    const h = harness(['7E81009621234 010203'.replace(/ /g, ''), '7E81009621234010203\r7E821040506AAAAAAAA']);
    await h.connect();
    const out = await h.connector.send(Buffer.from([0x22, 0x12, 0x34]), undefined, { responses: 1 });
    expect(out).toEqual(Buffer.from([0x62, 0x12, 0x34, 1, 2, 3, 4, 5, 6]));
    expect(h.sent).toEqual(['2212341', '221234']);
  });
});

describe('Elm327DeviceConnector.msSinceRead', () => {
  afterEach(() => jest.useRealTimers());

  it('counts from the last DID answer of that ECU; mode 01 does not count', async () => {
    jest.useFakeTimers();
    const h = harness(['7E803410D32', '7E8056211BD0E00']);
    await h.connect();
    await h.connector.send(Buffer.from([0x01, 0x0d]), undefined, { physical: true });
    expect(h.connector.msSinceRead()).toBeNull();
    await h.connector.send(Buffer.from([0x22, 0x11, 0xbd]));
    jest.advanceTimersByTime(1500);
    expect(h.connector.msSinceRead()).toBe(1500);
    expect(h.connector.msSinceRead('714')).toBeNull();
  });
});
