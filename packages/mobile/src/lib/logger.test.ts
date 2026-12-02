/**
 * SPEC 0029 (contract §1.1) — logger.ts: fire-and-forget structured logging.
 * `insertLog` (log_repository) is mocked so this is a pure boundary test: the
 * 4 public functions (logDebug/logInfo/logWarn/logError) build the right
 * LogEntry shape and dispatch it without awaiting or ever throwing, even when
 * the underlying persistence rejects (CA2).
 */
const mockInsertLog = jest.fn();
jest.mock('@/services/log_repository', () => ({
  enqueueLog: (...args: unknown[]) => mockInsertLog(...args)
}));

import { logDebug, logInfo, logWarn, logError } from './logger';

beforeEach(() => {
  jest.clearAllMocks();
  mockInsertLog.mockResolvedValue(undefined);
});

describe('logger (SPEC 0029 — CA1 boundary)', () => {
  it('logInfo dispatches a level="info" LogEntry with the given tag/message', () => {
    logInfo('ble_scanner', 'scan started');

    expect(mockInsertLog).toHaveBeenCalledTimes(1);
    expect(mockInsertLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'info',
        tag: 'ble_scanner',
        message: 'scan started',
        meta: { sessionId: null, connection: 'idle' },
        timestamp: expect.any(Number)
      })
    );
  });

  it('logDebug dispatches a level="debug" LogEntry', () => {
    logDebug('storage', 'save failed; degrading to in-memory');

    expect(mockInsertLog).toHaveBeenCalledTimes(1);
    expect(mockInsertLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'debug',
        tag: 'storage',
        message: 'save failed; degrading to in-memory',
        meta: { sessionId: null, connection: 'idle' },
        timestamp: expect.any(Number)
      })
    );
  });

  it('logWarn dispatches a level="warn" LogEntry', () => {
    logWarn('widget_repository', 'save failed; degrading to in-memory');

    expect(mockInsertLog).toHaveBeenCalledTimes(1);
    expect(mockInsertLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'warn',
        tag: 'widget_repository',
        message: 'save failed; degrading to in-memory',
        meta: { sessionId: null, connection: 'idle' },
        timestamp: expect.any(Number)
      })
    );
  });

  it('logError dispatches a level="error" LogEntry', () => {
    logError('connection_session', 'connect failed');

    expect(mockInsertLog).toHaveBeenCalledTimes(1);
    expect(mockInsertLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        tag: 'connection_session',
        message: 'connect failed',
        meta: { sessionId: null, connection: 'idle' },
        timestamp: expect.any(Number)
      })
    );
  });

  it('passes meta through untouched (no serialization at this layer)', () => {
    logError('ble_scanner', 'connect failed', { address: 'AA' });

    expect(mockInsertLog).toHaveBeenCalledWith(
      expect.objectContaining({
        level: 'error',
        tag: 'ble_scanner',
        message: 'connect failed',
        meta: { sessionId: null, connection: 'idle', address: 'AA' },
        timestamp: expect.any(Number)
      })
    );
  });
});

describe('logger (SPEC 0029 — CA2, never throws)', () => {
  it('does not throw synchronously even when enqueueLog() throws', () => {
    mockInsertLog.mockImplementation(() => { throw new Error('sql fail'); });

    expect(() => logError('t', 'm')).not.toThrow();
  });

  it('leaves no unhandled rejection behind — the internal .catch() swallows it', async () => {
    mockInsertLog.mockImplementation(() => { throw new Error('sql fail'); });

    logError('t', 'm');

    // Flush the microtask queue; if the rejection escaped uncaught, this
    // test (or a later one in the same run) would fail/crash.
    await new Promise((r) => setTimeout(r, 0));
  });
});
