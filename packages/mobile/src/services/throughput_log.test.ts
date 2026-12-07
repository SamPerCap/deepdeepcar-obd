/** SPEC 0070 RF6 — one `throughput` log row per window: requests, signals, busy time, rps/sps, link. */
const mockLogInfo = jest.fn();
jest.mock('@/lib/logger', () => ({ logInfo: (...a: unknown[]) => mockLogInfo(...a) }));

import {
  THROUGHPUT_WINDOW_MS,
  flushThroughput,
  recordBusRequest,
  recordSignal,
  recordSweepBurst,
  resetThroughputForTests,
  setThroughputLinkDescriber
} from './throughput_log';

beforeEach(() => {
  mockLogInfo.mockReset();
  resetThroughputForTests();
});

describe('throughput log', () => {
  it('writes nothing until the window expires, then one row with rates over busy time', () => {
    setThroughputLinkDescriber(() => ({ multiPid: true }));
    const t0 = 1_000_000;
    recordBusRequest(200, t0);
    recordSignal(t0);
    recordSignal(t0);
    recordBusRequest(300, t0 + 1000);
    for (let i = 0; i < 6; i++) recordSignal(t0 + 1000);
    expect(mockLogInfo).not.toHaveBeenCalled();
    recordBusRequest(100, t0 + THROUGHPUT_WINDOW_MS); // first record after expiry closes the window
    expect(mockLogInfo).toHaveBeenCalledTimes(1);
    const [tag, , row] = mockLogInfo.mock.calls[0];
    expect(tag).toBe('throughput');
    // 2 requests, 8 signals in 500 ms busy → 4 rps, 16 sps
    expect(row).toEqual({ windowMs: THROUGHPUT_WINDOW_MS, requests: 2, signals: 8, busyMs: 500, rps: 4, sps: 16, sweepRequests: 0, sweepBusyMs: 0, link: { multiPid: true } });
  });

  it('a window without requests writes nothing; flush closes the current one', () => {
    recordSignal(5);
    flushThroughput(10);
    expect(mockLogInfo).not.toHaveBeenCalled();
    recordBusRequest(0, 20);
    flushThroughput(30);
    expect(mockLogInfo).toHaveBeenCalledWith('throughput', expect.any(String), expect.objectContaining({ requests: 1, rps: null, sps: null }));
  });

  it('SPEC 0071: sweep bursts are counted apart and alone are enough to write the row', () => {
    recordSweepBurst(8, 900, 5);
    recordSweepBurst(4, 500, 6);
    flushThroughput(10);
    expect(mockLogInfo).toHaveBeenCalledWith('throughput', expect.any(String), expect.objectContaining({ requests: 0, sweepRequests: 12, sweepBusyMs: 1400 }));
  });
});
