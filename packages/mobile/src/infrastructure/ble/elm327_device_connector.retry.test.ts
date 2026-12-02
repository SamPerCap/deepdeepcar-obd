/** SPEC 0045 CA7 — send() retries on transient failures. */
const mockLogWarn = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: (...a: unknown[]) => mockLogWarn(...a),
  logError: jest.fn()
}));

import { Elm327DeviceConnector, DEFAULT_ELM327_OPTIONS } from './elm327_device_connector';
import { Elm327Error } from './elm327_errors';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';

function connectedConnector(sendResponses: Array<Buffer | Error>, maxRetries = 1) {
  const writeAndRead = jest.fn(async (): Promise<Buffer> => Buffer.from('OK\r>'));
  const drain = jest.fn(async () => undefined);
  const pipe: BleBytePipe = { open: jest.fn(async () => undefined), close: jest.fn(async () => undefined), isOpen: () => true, writeAndRead, drain };
  const connector = new Elm327DeviceConnector(pipe, { ...DEFAULT_ELM327_OPTIONS, maxRetries, functionalHeader: undefined });
  return {
    connector,
    writeAndRead,
    drain,
    async connect() {
      await connector.connect('AA');
      writeAndRead.mockClear();
      drain.mockClear();
      for (const r of sendResponses) {
        if (r instanceof Error) writeAndRead.mockRejectedValueOnce(r);
        else writeAndRead.mockResolvedValueOnce(r);
      }
    }
  };
}

beforeEach(() => mockLogWarn.mockClear());

describe('Elm327DeviceConnector.send — reintentos (SPEC 0045 RF5)', () => {
  it('timeout followed by a good response: returns the good one after 1 retry with drain and log', async () => {
    const h = connectedConnector([new TimeoutError(3000, 'BLE writeAndRead'), Buffer.from('410C1AF8\r\r>')]);
    await h.connect();
    await expect(h.connector.send(Buffer.from([0x01, 0x0c]))).resolves.toEqual(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    expect(h.writeAndRead).toHaveBeenCalledTimes(2);
    expect(h.drain).toHaveBeenCalledTimes(1);
    expect(mockLogWarn).toHaveBeenCalledWith('elm327_connector', 'retrying request', expect.objectContaining({ attempt: 1, error: 'TimeoutError' }));
  });

  it('a corrupt response is retried; NO DATA is not', async () => {
    const corrupt = connectedConnector([Buffer.from('41#C\r>'), Buffer.from('410C1AF8\r>')]);
    await corrupt.connect();
    await expect(corrupt.connector.send(Buffer.from([0x01, 0x0c]))).resolves.toHaveLength(4);

    const noData = connectedConnector([Buffer.from('NO DATA\r>')]);
    await noData.connect();
    await expect(noData.connector.send(Buffer.from([0x01, 0x0c]))).rejects.toThrow(/NO DATA/);
    expect(noData.writeAndRead).toHaveBeenCalledTimes(1);
  });

  it('once retries are exhausted it rethrows the last error', async () => {
    const last = new TimeoutError(3000, 'second');
    const h = connectedConnector([new TimeoutError(3000, 'first'), last]);
    await h.connect();
    await expect(h.connector.send(Buffer.from([0x01, 0x0c]))).rejects.toBe(last);
    expect(h.writeAndRead).toHaveBeenCalledTimes(2);
  });

  it('maxRetries 0 disables retrying', async () => {
    const h = connectedConnector([Buffer.from('ZZ\r>')], 0);
    await h.connect();
    await expect(h.connector.send(Buffer.from([0x01, 0x0c]))).rejects.toBeInstanceOf(Elm327Error);
    expect(h.writeAndRead).toHaveBeenCalledTimes(1);
  });
});
