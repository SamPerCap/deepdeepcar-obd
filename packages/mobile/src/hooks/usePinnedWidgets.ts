import { useCallback, useEffect, useRef, useState } from 'react';
import { useWidgetStore } from '@/store/widget_store';
import { loadPinnedWidgets, savePinnedWidgets } from '@/services/widget_repository';

export interface UsePinnedWidgets {
  pinned: string[];
  toggle: (did: string) => void; // actualiza store Y persiste (write-through)
  ready: boolean;
}

/**
 * Puente entre el store reactivo (widget_store) y la persistencia (widget_repository).
 * En montaje hidrata el store desde SQLite una vez; `toggle` hace write-through
 * (store + persist fire-and-forget). Devolver `pinned` del store hace que Home y
 * TelemetryAdvanced compartan estado sin recargar (CA8); SQLite garantiza la
 * supervivencia a remount/reinicio (CA5). Resiliente: fallos SQLite → solo memoria.
 */
export function usePinnedWidgets(): UsePinnedWidgets {
  const pinned = useWidgetStore((s) => s.pinned);
  const setPinned = useWidgetStore((s) => s.setPinned);
  const togglePin = useWidgetStore((s) => s.togglePin);
  const [ready, setReady] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hidratar exactamente una vez
    startedRef.current = true;
    loadPinnedWidgets()
      .then(setPinned)
      .catch(() => undefined) // resiliente: fallo de SQLite → store-only, nunca lanza (§7.3)
      .finally(() => setReady(true));
  }, [setPinned]);

  const toggle = useCallback(
    (did: string): void => {
      togglePin(did);
      void savePinnedWidgets(useWidgetStore.getState().pinned); // write-through, fire-and-forget
    },
    [togglePin]
  );

  return { pinned, toggle, ready };
}
