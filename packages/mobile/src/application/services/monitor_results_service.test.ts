jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { readMonitorResults, type MonitorPorts } from '@/application/services/monitor_results_service';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

function bitmap(base: number, mids: number[]): number[] {
  const bytes = [0, 0, 0, 0];
  for (const mid of mids) {
    const i = mid - base - 1;
    bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  return [0x46, base, ...bytes];
}
const block = (mid: number, tid: number, value: number, min: number, max: number): number[] => [mid, tid, 0x24, 0, value, 0, min, 0, max];

function ports(answers: Record<number, number[] | Error>): MonitorPorts & { sent: number[] } {
  const sent: number[] = [];
  return {
    sent,
    async request(data) {
      expect(data[0]).toBe(0x06);
      sent.push(data[1]);
      const a = answers[data[1]];
      if (a === undefined) throw new Elm327Error('ELM327: NO DATA');
      if (a instanceof Error) throw a;
      return Buffer.from(a);
    }
  };
}

describe('readMonitorResults', () => {
  it('null when 06 00 is not answered or negative', async () => {
    expect(await readMonitorResults(ports({}))).toBeNull();
    expect(await readMonitorResults(ports({ 0x00: [0x7f, 0x06, 0x12] }))).toBeNull();
  });

  it('follows the bitmap chain while the last bit is set, then asks each test MID', async () => {
    const p = ports({
      0x00: bitmap(0x00, [0x01, 0x20]),
      0x20: bitmap(0x20, [0x21, 0x40]),
      0x40: bitmap(0x40, [0x60]),
      0x60: bitmap(0x60, [0x80]),
      0x80: bitmap(0x80, [0xa0]),
      0xa0: bitmap(0xa0, [0xa2, 0xa3, 0xa4]),
      0x01: [0x46, ...block(0x01, 1, 5, 0, 10)],
      0x21: [0x46, ...block(0x21, 1, 5, 0, 10)],
      0xa2: [0x46, ...block(0xa2, 0x0b, 0, 0, 10)],
      0xa3: [0x46, ...block(0xa3, 0x0b, 12, 0, 10)],
      0xa4: [0x46, ...block(0xa4, 0x0b, 0, 0, 10)]
    });
    const tests = await readMonitorResults(p);
    expect(p.sent).toEqual([0x00, 0x20, 0x40, 0x60, 0x80, 0xa0, 0x01, 0x21, 0xa2, 0xa3, 0xa4]);
    expect(tests?.map((t) => [t.mid, t.pass])).toEqual([
      [0x01, true],
      [0x21, true],
      [0xa2, true],
      [0xa3, false],
      [0xa4, true]
    ]);
  });

  it('stops at a bitmap without the continuation bit and skips unreadable MIDs', async () => {
    const p = ports({ 0x00: bitmap(0x00, [0x01, 0x02]), 0x01: [0x46, 0x01, 0x01], 0x02: [0x46, ...block(0x02, 1, 1, 0, 2)] });
    const tests = await readMonitorResults(p);
    expect(p.sent).toEqual([0x00, 0x01, 0x02]);
    expect(tests?.map((t) => t.mid)).toEqual([0x02]);
  });

  it('a link loss propagates', async () => {
    await expect(readMonitorResults(ports({ 0x00: new ConnectionError('lost') }))).rejects.toBeInstanceOf(ConnectionError);
  });
});
