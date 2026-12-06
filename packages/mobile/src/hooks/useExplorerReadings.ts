import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { CodeNotSupportedError, isUnsupportedResponse, parseRefString, readCode } from '@/services/sensor_reader';
import type { ReadSlot } from '@/lib/explorer_view';
import { planPollCycle } from '@/lib/poll_plan';

export type ExplorerReadFn = (key: string) => Promise<SensorReadingResponseDTO>;

/** Default: readCode, which goes through the transport mutex ('live' priority). */
const defaultRead: ExplorerReadFn = (key) => {
  const ref = parseRefString(key);
  if (!ref) return Promise.reject(new Error(`non-canonical ref: ${key}`));
  return readCode(ref);
};

/**
 * UI step 4: polls the Explorer's visible keys every `intervalMs`.
 * Unlike useLiveReadings, it keeps WHY a reading failed (unsupported
 * vs. no response) and the timestamps of the last two
 * readings, from which the status and frequency are derived. Sequential tick, skipped
 * if the previous one is still in flight; `enabled=false` to stop without clearing what was read.
 * SPEC 0062 RF5: same per-unit grouping and NON_ENGINE_POLL_MS throttle as useLiveReadings.
 */
export function useExplorerReadings(
  keys: readonly string[],
  enabled: boolean,
  intervalMs: number = 1000,
  read: ExplorerReadFn = defaultRead,
  now: () => number = Date.now
): Record<string, ReadSlot> {
  const [slots, setSlots] = useState<Record<string, ReadSlot>>({});
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  const keysKey = keys.join(',');

  useEffect(() => {
    if (!enabled || keysKey === '') return;
    const current = keysKey.split(',');
    let cancelled = false;
    let inFlight = false;
    const polledAt = new Map<string, number>();
    const tick = async (): Promise<void> => {
      if (inFlight) return;
      inFlight = true;
      try {
        for (const key of planPollCycle(current, polledAt, now())) {
          if (cancelled) return;
          polledAt.set(key, now());
          let slot: ReadSlot;
          try {
            const dto = await readRef.current(key);
            slot = { ok: true, dto, at: now() };
          } catch (error) {
            const unsupported = error instanceof CodeNotSupportedError || isUnsupportedResponse(error);
            slot = { ok: false, unsupported, at: now() };
          }
          if (cancelled) return;
          const fresh = slot;
          setSlots((prev) => {
            const before = prev[key];
            const next: ReadSlot = fresh.ok && before?.ok ? { ...fresh, prevAt: before.at } : fresh;
            return { ...prev, [key]: next };
          });
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [keysKey, enabled, intervalMs, now]);

  return slots;
}
