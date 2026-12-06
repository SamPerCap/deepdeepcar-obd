const mockLogInfo = jest.fn();
jest.mock('@/lib/logger', () => ({ logInfo: (...args: unknown[]) => mockLogInfo(...args) }));

import { sampleReading, flushReadingWindow, failureReason } from './reading_sampler';
import { setLogContext, resetLogContext } from '@/lib/log_context';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { READING_WINDOW_MS } from '@/lib/reading_window';

describe('reading_sampler (SPEC 0064 RF5)', () => {
  afterEach(() => {
    flushReadingWindow();
    mockLogInfo.mockClear();
    resetLogContext();
  });

  it('emits one log row per closed window, tagged with its session', () => {
    setLogContext({ sessionId: 7 });
    sampleReading('PID:0C', { ok: true, value: 800, unit: 'rpm', latencyMs: 30 }, 0);
    expect(mockLogInfo).not.toHaveBeenCalled();
    sampleReading('PID:0C', { ok: true, value: 900, unit: 'rpm', latencyMs: 30 }, READING_WINDOW_MS);
    expect(mockLogInfo).toHaveBeenCalledTimes(1);
    expect(mockLogInfo).toHaveBeenCalledWith('readings', 'readings window', expect.objectContaining({ sessionId: 7 }));
  });

  it('closes the window when the session changes', () => {
    setLogContext({ sessionId: 1 });
    sampleReading('PID:0D', { ok: true, value: 5, unit: 'km/h', latencyMs: 1 }, 0);
    setLogContext({ sessionId: 2 });
    sampleReading('PID:0D', { ok: true, value: 6, unit: 'km/h', latencyMs: 1 }, 10);
    expect(mockLogInfo).toHaveBeenCalledWith('readings', 'readings window', expect.objectContaining({ sessionId: 1 }));
    mockLogInfo.mockClear();
    flushReadingWindow();
    expect(mockLogInfo).toHaveBeenCalledWith('readings', 'readings window', expect.objectContaining({ sessionId: 2 }));
  });

  it('flush with nothing pending writes nothing', () => {
    flushReadingWindow();
    expect(mockLogInfo).not.toHaveBeenCalled();
  });

  it('failureReason: NRC byte for UDS negatives, class name otherwise', () => {
    expect(failureReason(new UDSNegativeResponseError(0x22, 0x31))).toBe('UDSNegativeResponseError:0x31');
    expect(failureReason(new TypeError('x'))).toBe('TypeError');
    expect(failureReason('boom')).toBe('string');
  });
});
