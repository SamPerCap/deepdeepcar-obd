/** Audit P1-1 - functional header 7DF for OBD, physical 7E0 for UDS, no redundant ATSH. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { Elm327DeviceConnector } from './elm327_device_connector';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';

function harness(reply: (line: string) => string) {
  const sent: string[] = [];
  const writeAndRead = jest.fn(async (b: Buffer) => {
    const line = b.toString('ascii').replace('\r', '');
    sent.push(line);
    return Buffer.from(reply(line) + '\r>', 'ascii');
  });
  const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain: jest.fn(async () => undefined) };
  return { connector: new Elm327DeviceConnector(pipe), sent };
}

describe('Elm327DeviceConnector — cabeceras (P1-1)', () => {
  it('init with ATH1, OBD via 7DF and UDS via 7E0, switching header only when needed', async () => {
    const { connector, sent } = harness((l) => (l.startsWith('AT') ? 'OK' : l.startsWith('01') ? '7E8044100BE3F' : '7E803620093'));
    await connector.connect('X');
    expect(sent).toContain('ATH1');
    expect(sent[sent.length - 1]).toBe('ATSH7E0');
    sent.length = 0;
    await connector.send(Buffer.from([0x01, 0x00]));
    await connector.send(Buffer.from([0x01, 0x0c]));
    await connector.send(Buffer.from([0x22, 0x00, 0x93]));
    expect(sent).toEqual(['ATSH7DF', '0100', '010C', 'ATSH7E0', '220093']);
  });

  it('sendAllEcu returns the ECU of each response', async () => {
    const { connector } = harness((l) => (l.startsWith('AT') ? 'OK' : '7E9034300AAAAAAAA\r7E806430103010302'));
    await connector.connect('X');
    const out = await connector.sendAllEcu(Buffer.from([0x03]));
    expect(out.map((m) => m.ecu)).toEqual(['7E8', '7E9']);
  });

  it('if the adapter rejects ATSH7DF it carries on via 7E0 and does not retry', async () => {
    const { connector, sent } = harness((l) => (l === 'ATSH7DF' ? '?' : l.startsWith('AT') ? 'OK' : '410C1AF8'));
    await connector.connect('X');
    sent.length = 0;
    await expect(connector.send(Buffer.from([0x01, 0x0c]))).resolves.toEqual(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    await connector.send(Buffer.from([0x01, 0x0c]));
    expect(sent).toEqual(['ATSH7DF', '010C', '010C']);
  });

  it('if the adapter rejects ATH1 it keeps connecting (headerless responses, ecu null)', async () => {
    const { connector } = harness((l) => (l === 'ATH1' ? '?' : l.startsWith('AT') ? 'OK' : '410C1AF8'));
    await connector.connect('X');
    expect(await connector.sendAllEcu(Buffer.from([0x01, 0x0c]))).toEqual([{ ecu: null, data: Buffer.from([0x41, 0x0c, 0x1a, 0xf8]) }]);
  });
});
