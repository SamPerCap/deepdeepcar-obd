import { useCallback, useEffect, useState } from 'react';
import { resolveSegment, type SegmentDef } from '@/lib/segments';

/**
 * SPEC 0072 — active segment of a tab. Follows the `segment` route param (a deep link
 * arriving while the tab is mounted switches it) and, on a press, writes it back with
 * `setParams` so «back» from a stacked detail returns to the same segment. Without a
 * navigator (standalone screen tests) the choice lives in local state only.
 */
export function useSegment<K extends string>(
  segments: ReadonlyArray<SegmentDef<K>>,
  param: unknown,
  setParams?: (params: { segment: K }) => void
): [K, (key: K) => void] {
  const resolved = resolveSegment(segments, param);
  const [active, setActive] = useState<K>(resolved);

  useEffect(() => {
    setActive(resolved);
  }, [resolved]);

  const select = useCallback(
    (key: K) => {
      setActive(key);
      setParams?.({ segment: key });
    },
    [setParams]
  );

  return [active, select];
}
