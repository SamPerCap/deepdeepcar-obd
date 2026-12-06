import { ReadingWindow, READING_WINDOW_MS, MAX_WINDOW_REFS } from './reading_window';

describe('ReadingWindow (SPEC 0064 RF5)', () => {
  it('aggregates min/max/last/unit/latency per ref and fail reasons', () => {
    const w = new ReadingWindow();
    expect(w.record('PID:0C', { ok: true, value: 800, unit: 'rpm', latencyMs: 40 }, 1000)).toBeNull();
    w.record('PID:0C', { ok: true, value: 2400, unit: 'rpm', latencyMs: 80 }, 2000);
    w.record('PID:0C', { ok: true, value: 1500, unit: 'rpm', latencyMs: 60 }, 3000);
    w.record('PID:0C', { ok: false, reason: 'EcuSilentError', latencyMs: 0 }, 3500);
    w.record('DID:F190@7E8', { ok: false, reason: 'UDSNegativeResponseError:0x31', latencyMs: 20 }, 4000);
    const out = w.flush();
    expect(out).toEqual({
      windowStartMs: 1000,
      windowMs: 3000,
      refs: {
        'PID:0C': {
          n: 4,
          ok: 3,
          fail: { EcuSilentError: 1 },
          min: 800,
          max: 2400,
          last: 1500,
          unit: 'rpm',
          latMsAvg: Math.round((40 + 80 + 60 + 0) / 4),
          latMsMax: 80
        },
        'DID:F190@7E8': {
          n: 1,
          ok: 0,
          fail: { 'UDSNegativeResponseError:0x31': 1 },
          min: null,
          max: null,
          last: null,
          unit: null,
          latMsAvg: 20,
          latMsMax: 20
        }
      }
    });
    expect(w.flush()).toBeNull();
  });

  it('closes the window on the first sample after READING_WINDOW_MS and starts a new one with it', () => {
    const w = new ReadingWindow();
    w.record('PID:0D', { ok: true, value: 10, unit: 'km/h', latencyMs: 5 }, 0);
    const closed = w.record('PID:0D', { ok: true, value: 50, unit: 'km/h', latencyMs: 5 }, READING_WINDOW_MS);
    expect(closed?.refs['PID:0D']).toMatchObject({ n: 1, last: 10 });
    expect(closed?.windowMs).toBe(0);
    expect(w.flush()?.refs['PID:0D']).toMatchObject({ n: 1, last: 50 });
  });

  it('caps distinct refs per window and counts the overflow', () => {
    const w = new ReadingWindow();
    for (let i = 0; i < MAX_WINDOW_REFS + 3; i++) {
      w.record(`DID:${i}`, { ok: true, value: i, unit: '', latencyMs: 1 }, i);
    }
    const out = w.flush();
    expect(Object.keys(out!.refs)).toHaveLength(MAX_WINDOW_REFS);
    expect(out!.droppedRefs).toBe(3);
  });

  it('ignores non-finite values for min/max but keeps last', () => {
    const w = new ReadingWindow();
    w.record('PID:05', { ok: true, value: Number.NaN, unit: '°C', latencyMs: 1 }, 0);
    expect(w.flush()?.refs['PID:05']).toMatchObject({ min: null, max: null, last: null, ok: 1 });
  });
});
