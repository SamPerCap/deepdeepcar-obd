import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodeByRef } from '@/services/sensor_reader';
import { planPollCycle } from '@/lib/poll_plan';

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
 */
export function useLiveReadings(
  refs: readonly string[],
  intervalMs: number = 1000,
  read: (ref: string) => Promise<SensorReadingResponseDTO> = readCodeByRef,
  enabled: boolean = true
): LiveReadingsState {
  const refsKey = refs.join(',');
  const [readings, setReadings] = useState<LiveReadingsState>(() => nullMap(refs));
  const readRef = useRef(read);

  useEffect(() => {
    readRef.current = read;
  }, [read]);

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
        for (const ref of planPollCycle(current, polledAt, Date.now())) {
          if (cancelled) {
            return;
          }
          polledAt.set(ref, Date.now());
          try {
            const r = await readRef.current(ref);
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
