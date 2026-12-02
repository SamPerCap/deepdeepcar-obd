/**
 * SPEC 0006 (Real-time Dashboard) — useAutoRefresh generic polling hook.
 *
 * Smoke suite: verifies the two behavioral guarantees the contract promises
 * (CA3) — periodic invocation and cleanup on unmount. Not exhaustive on the
 * inFlight-overlap guard (documented in the design, left to manual/CA6 checks).
 */
import { renderHook } from '@testing-library/react-native';
import { useAutoRefresh } from './useAutoRefresh';

describe('useAutoRefresh (CA3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('calls the callback after intervalMs elapses', async () => {
    const callback = jest.fn();
    renderHook(() => useAutoRefresh(callback, 500, true));

    expect(callback).not.toHaveBeenCalled();

    // advanceTimersByTimeAsync (not the sync variant) flushes microtasks
    // between ticks, so the hook's async inFlight guard resets before the
    // next tick — matching real-timer behavior where 500ms always elapses.
    await jest.advanceTimersByTimeAsync(500);
    expect(callback).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(500);
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it('stops calling the callback after unmount', () => {
    const callback = jest.fn();
    const { unmount } = renderHook(() => useAutoRefresh(callback, 500, true));

    jest.advanceTimersByTime(500);
    expect(callback).toHaveBeenCalledTimes(1);

    unmount();
    jest.advanceTimersByTime(2000);

    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('does not schedule polling when enabled is false', () => {
    const callback = jest.fn();
    renderHook(() => useAutoRefresh(callback, 500, false));

    jest.advanceTimersByTime(2000);
    expect(callback).not.toHaveBeenCalled();
  });
});
