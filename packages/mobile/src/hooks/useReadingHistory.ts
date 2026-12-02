import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { pushTimedReading, type TimedPoint } from '@/lib/sensor_status';

/**
 * UI step 8 — fixed-window buffer (`max` readings) per ref for the line charts, with the
 * arrival time of each reading: a connection drop leaves a gap in time and the chart
 * draws it as a gap (`chart_path.ts:gapThreshold`), not as a continuous segment.
 * Only a NEW reading is recorded (different object identity): if the `readings` map is rebuilt
 * because of another ref, unchanged readings are not duplicated. The other references are kept,
 * so memoized cards without changes are not repainted.
 */
export function useReadingHistory(
  refs: readonly string[],
  readings: Readonly<Record<string, SensorReadingResponseDTO | null | undefined>>,
  max = 60,
  now: () => number = Date.now
): Record<string, TimedPoint[]> {
  const [history, setHistory] = useState<Record<string, TimedPoint[]>>({});
  const seen = useRef(new Map<string, SensorReadingResponseDTO>());
  useEffect(() => {
    const fresh: Array<[string, number]> = [];
    for (const ref of refs) {
      const r = readings[ref];
      if (r && seen.current.get(ref) !== r) {
        seen.current.set(ref, r);
        fresh.push([ref, r.value]);
      }
    }
    if (fresh.length === 0) return;
    const t = now();
    setHistory((prev) => {
      const next: Record<string, TimedPoint[]> = { ...prev };
      for (const [ref, v] of fresh) next[ref] = pushTimedReading(prev[ref] ?? [], v, t, max);
      return next;
    });
  }, [readings, refs, max, now]);
  return history;
}
