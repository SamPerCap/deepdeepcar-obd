import { useEffect, useRef } from 'react';

/**
 * Generic, reusable polling hook. Invokes `callback` every `intervalMs`
 * while `enabled` is true, and stops cleanly on unmount or when disabled.
 *
 * Robustness guarantees:
 * - Latest-ref pattern: the newest `callback` is always used without
 *   restarting the interval on every render (no stale closures, no churn).
 * - Anti-overlap guard: a new tick is skipped while the previous callback
 *   is still in flight, so a slow backend never queues up requests.
 * - Cleanup: the interval is cleared on unmount/disable — no leaks.
 *
 * @param callback Work to run each tick (sync or async).
 * @param intervalMs Delay between ticks, in milliseconds.
 * @param enabled When false, polling is paused (default true).
 */
export function useAutoRefresh(
  callback: () => void | Promise<void>,
  intervalMs: number,
  enabled: boolean = true
): void {
  const savedCallback = useRef(callback);
  const inFlight = useRef(false);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    async function tick(): Promise<void> {
      if (inFlight.current) {
        return;
      }
      inFlight.current = true;
      try {
        await savedCallback.current();
      } finally {
        inFlight.current = false;
      }
    }

    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, enabled]);
}
