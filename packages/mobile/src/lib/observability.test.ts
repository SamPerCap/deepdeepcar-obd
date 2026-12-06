/** SPEC 0054 — log context, decision, zod, log anonymizer, log pipe and global handlers. */
const mockInsertLog = jest.fn();
jest.mock('@/services/log_repository', () => ({
  enqueueLog: (...args: unknown[]) => mockInsertLog(...args)
}));

import { z } from 'zod';
import { logInfo, logDecision, logZodError } from './logger';
import { resetLogContext, setLogContext } from './log_context';
import { anonymizeLogs, MASKED_VIN } from './log_anonymizer';
import { LoggingBleBytePipe, printableAscii } from '@/infrastructure/ble/logging_byte_pipe';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { installGlobalErrorHandlers, resetGlobalErrorHandlersForTest } from '@/services/global_error_handlers';

const lastEntry = (): { level: string; tag: string; message: string; meta: Record<string, unknown> } =>
  mockInsertLog.mock.calls[mockInsertLog.mock.calls.length - 1][0];
const lastMeta = (): Record<string, unknown> => lastEntry().meta;

beforeEach(() => {
  jest.clearAllMocks();
  mockInsertLog.mockResolvedValue(undefined);
  resetLogContext();
});

describe('context (CA1)', () => {
  it('merges sessionId and connection; explicit meta wins', () => {
    setLogContext({ sessionId: 7, connection: 'connected' });
    logInfo('t', 'm', { pid: '0C' });
    expect(lastMeta()).toEqual({ sessionId: 7, connection: 'connected', pid: '0C' });
    logInfo('t', 'm', { sessionId: 99 });
    expect(lastMeta().sessionId).toBe(99);
  });
});

describe('logDecision / logZodError (RF5, RF6)', () => {
  it('logDecision stores rule, measured value, threshold and result', () => {
    logDecision('health', { rule: 'battery.rest', measured: 11.9, threshold: 12.2, result: 'red', unit: 'V' });
    expect(lastEntry().message).toBe('decision battery.rest: red');
    expect(lastMeta()).toMatchObject({ rule: 'battery.rest', measured: 11.9, threshold: 12.2, result: 'red', unit: 'V' });
  });

  it('logZodError summarizes issues with their path', () => {
    const r = z.object({ a: z.number() }).safeParse({ a: 'x' });
    expect(r.success).toBe(false);
    if (!r.success) logZodError('cat', r.error, { source: 'x.json' });
    expect(lastEntry().level).toBe('error');
    expect(lastMeta()).toMatchObject({ source: 'x.json', issueCount: 1 });
    expect((lastMeta().issues as string[])[0]).toMatch(/^a: /);
  });
});

describe('anonymizeLogs (CA5)', () => {
  const VIN = 'VSSZZZ6JZ9R123456';
  it('masks VIN and MAC in message and nested meta, without touching hex or the input', () => {
    const input = [
      {
        id: 1,
        level: 'info' as const,
        tag: 't',
        timestamp: 1,
        message: `vin ${VIN} mac AA:BB:CC:11:22:33`,
        meta: { deep: { v: [VIN] }, rxHex: '410c1af8', n: 3 }
      }
    ];
    const [out] = anonymizeLogs(input);
    expect(out.message).toBe(`vin ${MASKED_VIN} mac [mac]`);
    expect(out.meta).toEqual({ deep: { v: [MASKED_VIN] }, rxHex: '410c1af8', n: 3 });
    expect(input[0].message).toContain(VIN);
  });

  it('a 17-character ELM327 hex frame is not taken for a VIN (0100 bitmap reply)', () => {
    const message = '#10 0100\\r -> 7E8064100BE3EB813\\r\\r>';
    const [out] = anonymizeLogs([{ id: 1, level: 'debug', tag: 'elm327_io', timestamp: 1, message }]);
    expect(out.message).toBe(message);
  });

  it('a 17-digit string without letters is not taken for a VIN', () => {
    const [out] = anonymizeLogs([{ id: 1, level: 'debug', tag: 't', timestamp: 1, message: '12345678901234567' }]);
    expect(out.message).toBe('12345678901234567');
  });
});

class FakePipe implements BleBytePipe {
  constructor(private readonly responses: Array<Buffer | Error>) {}
  open = jest.fn(async () => undefined);
  close = jest.fn(async () => undefined);
  isOpen = (): boolean => true;
  drain = jest.fn(async () => undefined);
  async writeAndRead(): Promise<Buffer> {
    const r = this.responses.shift();
    if (r instanceof Error) throw r;
    return r ?? Buffer.alloc(0);
  }
}

describe('LoggingBleBytePipe (CA2)', () => {
  it('numbers requests, logs tx/rx and rethrows the same timeout', async () => {
    const timeout = new TimeoutError(3000, 'BLE writeAndRead');
    const pipe = new LoggingBleBytePipe(new FakePipe([Buffer.from('410C1AF8\r\r>'), timeout]), () => 0);
    await expect(pipe.writeAndRead(Buffer.from('010C\r'))).resolves.toEqual(Buffer.from('410C1AF8\r\r>'));
    expect(lastMeta()).toMatchObject({ requestId: 1, tx: '010C\\r' });
    await expect(pipe.writeAndRead(Buffer.from('0105\r'))).rejects.toBe(timeout);
    expect(lastEntry().level).toBe('warn');
    expect(lastMeta()).toMatchObject({ requestId: 2, error: 'TimeoutError', txHex: '303130350d' });
  });

  it('does not log the response of requests that identify the car (VIN)', async () => {
    const vinRx = Buffer.from('014\r0:4902015756575A\r\r>');
    const pipe = new LoggingBleBytePipe(new FakePipe([vinRx]), () => 0);
    await pipe.writeAndRead(Buffer.from('0902\r'));
    expect(lastEntry().message).toMatch(/identificador omitido/);
    expect(JSON.stringify(lastEntry())).not.toContain('5756575a');
  });

  it.each(['22F18C', '22F17C', '22F190'])('SPEC 0061 AC6: does not log the response of %s (serial / FAZIT / VIN)', async (tx) => {
    const pipe = new LoggingBleBytePipe(new FakePipe([Buffer.from('77E1014' + '62' + tx.slice(2) + '46415A\r\r>')]), () => 0);
    await pipe.writeAndRead(Buffer.from(`${tx}\r`));
    expect(lastEntry().message).toMatch(/identificador omitido/);
    expect(JSON.stringify(lastEntry()).toLowerCase()).not.toContain('46415a');
  });

  it('printableAscii makes CR/LF and non-printable characters visible', () => {
    expect(printableAscii(Buffer.from([0x41, 0x0d, 0x0a, 0x00, 0x3e]))).toBe('A\\r\\n.>');
  });
});

describe('installGlobalErrorHandlers (CA4)', () => {
  it('logs the error, calls the previous handler and is idempotent', () => {
    resetGlobalErrorHandlersForTest();
    const previous = jest.fn();
    let current: (e: unknown, f?: boolean) => void = previous;
    const errorUtils = {
      getGlobalHandler: () => current,
      setGlobalHandler: jest.fn((h: (e: unknown, f?: boolean) => void) => {
        current = h;
      })
    };
    const tracker = jest.fn();
    installGlobalErrorHandlers(errorUtils, { enablePromiseRejectionTracker: tracker });
    installGlobalErrorHandlers(errorUtils, { enablePromiseRejectionTracker: tracker });
    expect(errorUtils.setGlobalHandler).toHaveBeenCalledTimes(1);
    const boom = new Error('boom');
    current(boom, true);
    expect(previous).toHaveBeenCalledWith(boom, true);
    expect(lastEntry()).toMatchObject({ level: 'error', tag: 'global', message: 'fatal uncaught error' });
    tracker.mock.calls[0][0].onUnhandled(3, new Error('nope'));
    expect(lastMeta()).toMatchObject({ rejectionId: 3, errorMessage: 'nope' });
  });
});
