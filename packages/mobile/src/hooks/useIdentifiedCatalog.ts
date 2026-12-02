import { useEffect, useRef, useState } from 'react';
import { loadIdentifiedCatalog, fallbackCatalog } from '@/services/identified_catalog';
import type { CatalogSource } from '@/services/identified_catalog';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** State exposed by useIdentifiedCatalog (RF1). */
export interface UseIdentifiedCatalog {
  sensors: readonly IdentifiedSensor[];
  source: CatalogSource;
  ready: boolean;
}

/**
 * RF1: unified data source for the telemetry screens. Hydrates ONCE
 * on mount (usePinnedWidgets pattern); initial state = synchronous VAG
 * fallback, so no screen is empty even before ready (CA2).
 * Resilient: a load failure keeps the fallback and marks ready.
 */
export function useIdentifiedCatalog(): UseIdentifiedCatalog {
  const [state, setState] = useState<UseIdentifiedCatalog>(() => ({ ...fallbackCatalog(), ready: false }));
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hydrate exactly once
    startedRef.current = true;
    let cancelled = false;
    loadIdentifiedCatalog()
      .then((result) => {
        if (!cancelled) setState({ ...result, ready: true });
      })
      .catch(() => {
        if (!cancelled) setState((prev) => ({ ...prev, ready: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
