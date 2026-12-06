/** SPEC 0063 RF3 / AC2 — forbidden requests throw before anything reaches the adapter. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { Elm327DeviceConnector } from './elm327_device_connector';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ForbiddenRequestError } from '@/core/constants/read_only_services';

function harness() {
  const sent: string[] = [];
  const writeAndRead = jest.fn(async (b: Buffer) => {
    const line = b.toString('ascii').replace('\r', '');
    sent.push(line);
    return Buffer.from((line.startsWith('AT') ? 'OK' : '77E 03 59 02 FF') + '\r>', 'ascii');
  });
  const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain: jest.fn(async () => undefined) };
  return { connector: new Elm327DeviceConnector(pipe), sent };
}

describe('connector read-only whitelist', () => {
  it.each([
    ['19 05 00', '714'],
    ['14 FF FF FF', '714'],
    ['04', undefined],
    ['2E F1 90 00', '7E0'],
    ['31 01 02 03', '7E0']
  ])('%s → throws with no bus write (not even a header change)', async (req, target) => {
    const { connector, sent } = harness();
    await connector.connect('X');
    sent.length = 0;
    const data = Buffer.from(req.replace(/ /g, ''), 'hex');
    await expect(connector.sendAllEcu(data, target)).rejects.toBeInstanceOf(ForbiddenRequestError);
    await expect(connector.send(data, target)).rejects.toBeInstanceOf(ForbiddenRequestError);
    expect(sent).toEqual([]);
  });

  it('19 02 FF passes and reaches the bus', async () => {
    const { connector, sent } = harness();
    await connector.connect('X');
    sent.length = 0;
    await connector.sendAllEcu(Buffer.from([0x19, 0x02, 0xff]), '714').catch(() => undefined);
    expect(sent).toContain('1902FF');
  });
});
