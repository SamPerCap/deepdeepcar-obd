import { useEffect, useRef, useState } from 'react';
import { loadIdentifiedCatalog, fallbackCatalog } from '@/services/identified_catalog';
import type { CatalogSource } from '@/services/identified_catalog';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Estado expuesto por useIdentifiedCatalog (RF1). */
export interface UseIdentifiedCatalog {
  sensors: readonly IdentifiedSensor[];
  source: CatalogSource;
  ready: boolean;
}

/**
 * RF1: fuente de datos unificada de las pantallas de telemetría. Hidrata UNA
 * vez al montar (patrón usePinnedWidgets); estado inicial = fallback VAG
 * síncrono, así ninguna pantalla queda vacía ni antes de ready (CA2).
 * Resiliente: un fallo de carga conserva el fallback y marca ready.
 */
export function useIdentifiedCatalog(): UseIdentifiedCatalog {
  const [state, setState] = useState<UseIdentifiedCatalog>(() => ({ ...fallbackCatalog(), ready: false }));
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hidratar exactamente una vez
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
