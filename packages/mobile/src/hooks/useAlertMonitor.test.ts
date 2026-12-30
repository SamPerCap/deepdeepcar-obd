/** SPEC 0050 — alert monitor: fires, does not overlap and cleans up on disconnect/unmount. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));
jest.mock('@/services/alert_notifier', () => ({ notifyAlert: jest.fn() }));
jest.mock('@/services/sensor_reader', () => ({ withTransport: jest.fn() }));
let mockConnected = true;
jest.mock('@/store/device_store', () => ({
  useDeviceStore: (sel: (s: { connectionStatus: string }) => unknown) => sel({ connectionStatus: mockConnected ? 'connected' : 'disconnected' })
}));

import { renderHook, act } from '@testing-library/react-native';
import { useAlertMonitor, ALERT_POLL_MS, SPEED_LOST_TICKS, type AlertMonitorDeps } from './useAlertMonitor';
import { ALERT_RULES, ALERT_THRESHOLDS } from '@/application/services/alert_engine';

beforeEach(() => {
  jest.useFakeTimers();
  mockConnected = true;
});
afterEach(() => jest.useRealTimers());

function deps(sample: AlertMonitorDeps['sample']): AlertMonitorDeps {
  return { sample, notify: jest.fn(async () => undefined), now: () => Date.now() };
}

describe('useAlertMonitor', () => {
  it('sustained overtemperature → one notification', async () => {
    const d = deps(async () => ({ coolantC: ALERT_THRESHOLDS.overheatC, voltage: 14, rpm: 800 }));
    renderHook(() => useAlertMonitor(d));
    const hold = ALERT_RULES.find((r) => r.id === 'overheat')!.holdMs;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * (Math.ceil(hold / ALERT_POLL_MS) + 3));
    });
    expect(d.notify).toHaveBeenCalledTimes(1);
    expect((d.notify as jest.Mock).mock.calls[0][0].id).toBe('overheat');
  });

  it('disconnected does not sample', async () => {
    mockConnected = false;
    const sample = jest.fn(async () => ({ coolantC: 90, voltage: 14, rpm: 800 }));
    renderHook(() => useAlertMonitor(deps(sample)));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * 5);
    });
    expect(sample).not.toHaveBeenCalled();
  });

  it('does not overlap ticks if a sample takes longer than the period, and unmounting stops it', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const sample = jest.fn(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, ALERT_POLL_MS * 2));
      inFlight--;
      return { coolantC: 90, voltage: 14, rpm: 800 };
    });
    const { unmount } = renderHook(() => useAlertMonitor(deps(sample)));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * 10);
    });
    expect(maxInFlight).toBe(1);
    unmount();
    const calls = sample.mock.calls.length;
    await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * 10);
    expect(sample.mock.calls.length).toBe(calls);
  });

  it('P1-18/P1-17: the alert also shows in the app and the speed feeds driving mode', async () => {
    const showInApp = jest.fn();
    const onSpeed = jest.fn();
    const d: AlertMonitorDeps = {
      ...deps(async () => ({ coolantC: ALERT_THRESHOLDS.overheatC, voltage: 14, rpm: 800, speedKmh: 42 })),
      showInApp,
      onSpeed
    };
    const { unmount } = renderHook(() => useAlertMonitor(d));
    const hold = ALERT_RULES.find((r) => r.id === 'overheat')!.holdMs;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * (Math.ceil(hold / ALERT_POLL_MS) + 3));
    });
    expect(showInApp).toHaveBeenCalledTimes(1);
    expect(showInApp.mock.calls[0][0].id).toBe('overheat');
    expect(onSpeed).toHaveBeenCalledWith(42);
    unmount();
    expect(onSpeed).toHaveBeenLastCalledWith(null);
  });

  describe('driving mode when the speed cannot be read', () => {
    /** One speed per tick; `null` = that read failed. The last one repeats. */
    const speeds = (list: Array<number | null | Error>): AlertMonitorDeps & { onSpeed: jest.Mock } => {
      let i = 0;
      const sample: AlertMonitorDeps['sample'] = async () => {
        const next = list[Math.min(i++, list.length - 1)];
        if (next instanceof Error) throw next;
        return { coolantC: 90, voltage: 14, rpm: 2000, speedKmh: next };
      };
      return { ...deps(sample), onSpeed: jest.fn() };
    };
    const ticks = (n: number): Promise<void> => act(async () => { await jest.advanceTimersByTimeAsync(ALERT_POLL_MS * n + 1); });

    it('failed reads shorter than the limit never release it, whether the read or the whole sample failed', async () => {
      const d = speeds([100, null, new Error('BUS BUSY'), 100, ...Array<null>(SPEED_LOST_TICKS - 1).fill(null), 100]);
      renderHook(() => useAlertMonitor(d));
      await ticks(4 + SPEED_LOST_TICKS);
      expect(d.onSpeed.mock.calls.every(([v]) => v === 100)).toBe(true);
      expect(d.onSpeed.mock.calls.length).toBeGreaterThanOrEqual(3);
    });

    it('is released once after the limit (ignition off without having read 0 km/h)', async () => {
      const d = speeds([100, null]);
      renderHook(() => useAlertMonitor(d));
      await ticks(SPEED_LOST_TICKS);
      expect(d.onSpeed.mock.calls).toEqual([[100]]);
      await ticks(3);
      expect(d.onSpeed.mock.calls).toEqual([[100], [null]]);
    });
  });
});
