import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodesByRef, type BatchRead } from '@/services/sensor_reader';
import { livePollInterval, planPollCycle } from '@/lib/poll_plan';

export interface LiveReadingsState {
  [ref: string]: SensorReadingResponseDTO | null;
}

/** Initial/no-data map: each ref → null. */
function nullMap(refs: readonly string[]): LiveReadingsState {
  const map: LiveReadingsState = {};
  for (const ref of refs) {
    map[ref] = null;
  }
  return map;
}

/**
 * Polls read(ref) for each ref in `refs` every `intervalMs` (default 1000).
 * `refs` accepts canonical refs ('PID:0C', 'DID:0093') and legacy DIDs
 * ('IDE00193'): readCodeByRef dispatches (RF5, SPEC 0033). State is keyed
 * by the input string. The tick is SEQUENTIAL (the ELM327 transport is
 * strictly request/response — contract 0033 §2) and is SKIPPED if the
 * previous one is still in flight (the queue does not grow with slow reads). Failure or
 * no session → null (no-data). Clears the interval on unmount.
 * `read` is injectable for tests. `enabled=false` stops polling without clearing
 * the last readings (R3: screen without focus or app in the background).
 * SPEC 0062 RF5: each tick reads refs grouped per unit (one header switch per unit) and a
 * gateway-unit code at most every NON_ENGINE_POLL_MS; a skipped code keeps its last reading.
 * SPEC 0084: a slow engine value (`SLOW_ENGINE_REFS`) is read at most every SLOW_POLL_MS.
 * SPEC 0070 RF5: without an injected `read`, a cycle is ONE `readBatch` (readCodesByRef: engine
 * PIDs/DIDs packed into multi-code requests when the link allows it); an injected `read` keeps
 * the per-ref loop.
 */
export function useLiveReadings(
  refs: readonly string[],
  intervalMs: number = 1000,
  read?: (ref: string) => Promise<SensorReadingResponseDTO>,
  enabled: boolean = true,
  readBatch: (refs: readonly string[], options?: { shouldStop?: () => boolean }) => Promise<BatchRead> = readCodesByRef
): LiveReadingsState {
  const refsKey = refs.join(',');
  const [readings, setReadings] = useState<LiveReadingsState>(() => nullMap(refs));
  const readRef = useRef(read);
  const readBatchRef = useRef(readBatch);

  useEffect(() => {
    readRef.current = read;
    readBatchRef.current = readBatch;
  }, [read, readBatch]);

  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const current = refsKey ? refsKey.split(',') : [];
    if (lastKeyRef.current !== refsKey) {
      lastKeyRef.current = refsKey;
      setReadings(nullMap(current));
    }
    if (!enabled) {
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const polledAt = new Map<string, number>();
    const tick = async (): Promise<void> => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      try {
        const cycle = planPollCycle(current, polledAt, Date.now(), livePollInterval);
        const perRef = readRef.current;
        if (perRef === undefined) {
          if (cycle.length === 0) return;
          const started = Date.now();
          for (const ref of cycle) polledAt.set(ref, started);
          // Unmount / blur stops the cycle between requests (§12), like the per-ref loop below.
          const { items } = await readBatchRef.current(cycle, { shouldStop: () => cancelled });
          if (!cancelled) {
            setReadings((prev) => {
              const next = { ...prev };
              for (const item of items) next[item.ref] = 'value' in item ? item.value : null;
              return next;
            });
          }
          return;
        }
        for (const ref of cycle) {
          if (cancelled) {
            return;
          }
          polledAt.set(ref, Date.now());
          try {
            const r = await perRef(ref);
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: r }));
            }
          } catch {
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: null }));
            }
          }
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const id = setInterval(() => {
      void tick();
    }, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [refsKey, intervalMs, enabled]);

  return readings;
}
