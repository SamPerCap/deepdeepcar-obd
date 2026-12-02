/** Auditoría 2026-11-29 P1-2 — tokens de error del ELM327 que faltaban y '?' como línea completa. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { decodeElm327ToUds, findElm327ErrorToken } from './elm327_codec';
import { Elm327Error } from './elm327_errors';
import { Elm327DeviceConnector, DEFAULT_ELM327_OPTIONS } from './elm327_device_connector';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';

describe('tokens de error del ELM327', () => {
  it.each([
    ['BUS ERROR\r\r>', 'BUS ERROR'],
    ['BUS BUSY\r\r>', 'BUS BUSY'],
    ['DATA ERROR\r\r>', 'DATA ERROR'],
    ['41 0C 1A F8 <DATA ERROR\r\r>', 'DATA ERROR'],
    ['41 0C <RX ERROR\r\r>', 'RX ERROR'],
    ['FB ERROR\r\r>', 'FB ERROR'],
    ['LV RESET\r\r>', 'LV RESET'],
    ['ERR94\r\r>', 'ERR'],
    ['?\r\r>', '?']
  ])('%j → token %s y Elm327Error (no se parsea como hex)', (raw, token) => {
    expect(findElm327ErrorToken(raw.toUpperCase())).toBe(token);
    expect(() => decodeElm327ToUds(raw)).toThrow(Elm327Error);
  });

  it("un '?' dentro de una línea no es el token de comando no reconocido", () => {
    expect(findElm327ErrorToken('ELM327 V1.5?\r>')).toBeNull();
  });

  it('respuestas normales siguen sin token', () => {
    expect(findElm327ErrorToken('41 0C 1A F8\r\r>')).toBeNull();
    expect(findElm327ErrorToken('OK\r>')).toBeNull();
  });
});

describe('reintentos según token', () => {
  function connectorWith(responses: string[]): { connector: Elm327DeviceConnector; writeAndRead: jest.Mock } {
    const writeAndRead = jest.fn();
    for (const r of responses) writeAndRead.mockResolvedValueOnce(Buffer.from(r, 'ascii'));
    const pipe: BleBytePipe = {
      open: jest.fn(async () => undefined),
      close: jest.fn(async () => undefined),
      isOpen: () => true,
      writeAndRead,
      drain: jest.fn(async () => undefined)
    };
    return { connector: new Elm327DeviceConnector(pipe, { ...DEFAULT_ELM327_OPTIONS, initSequence: [], functionalHeader: undefined }), writeAndRead };
  }

  it('BUS BUSY es transitorio: se reintenta', async () => {
    const { connector, writeAndRead } = connectorWith(['OK\r>', 'BUS BUSY\r>', '41 0C 1A F8\r>']);
    await connector.connect('X');
    await expect(connector.send(Buffer.from([0x01, 0x0c]))).resolves.toEqual(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    expect(writeAndRead).toHaveBeenCalledTimes(3);
  });

  it('BUS ERROR es definitivo: no se reintenta', async () => {
    const { connector, writeAndRead } = connectorWith(['OK\r>', 'BUS ERROR\r>']);
    await connector.connect('X');
    await expect(connector.send(Buffer.from([0x01, 0x0c]))).rejects.toThrow('BUS ERROR');
    expect(writeAndRead).toHaveBeenCalledTimes(2);
  });

  it('ATZ usa su propio timeout (P1-3) y el init incluye ATAT1', async () => {
    const writeAndRead = jest.fn(async () => Buffer.from('OK\r>', 'ascii'));
    const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain: jest.fn(async () => undefined) };
    await new Elm327DeviceConnector(pipe).connect('X');
    const calls = writeAndRead.mock.calls as unknown as [Buffer, number | undefined][];
    const atz = calls.find(([b]) => b.toString('ascii') === 'ATZ\r');
    expect(atz?.[1]).toBe(DEFAULT_ELM327_OPTIONS.resetTimeoutMs);
    expect(calls.find(([b]) => b.toString('ascii') === 'ATE0\r')?.[1]).toBeUndefined();
    expect(calls.map(([b]) => b.toString('ascii'))).toContain('ATAT1\r');
  });
});
