import { useCallback, useEffect, useRef, useState } from 'react';
import { useWidgetStore } from '@/store/widget_store';
import { loadPinnedWidgets, savePinnedWidgets } from '@/services/widget_repository';

export interface UsePinnedWidgets {
  pinned: string[];
  toggle: (did: string) => void; // updates store AND persists (write-through)
  ready: boolean;
}

/**
 * Bridge between the reactive store (widget_store) and persistence (widget_repository).
 * On mount it hydrates the store from SQLite once; `toggle` does write-through
 * (store + fire-and-forget persist). Returning `pinned` from the store makes Home and
 * TelemetryAdvanced share state without reloading (CA8); SQLite guarantees
 * survival across remount/restart (CA5). Resilient: SQLite failures → memory only.
 */
export function usePinnedWidgets(): UsePinnedWidgets {
  const pinned = useWidgetStore((s) => s.pinned);
  const setPinned = useWidgetStore((s) => s.setPinned);
  const togglePin = useWidgetStore((s) => s.togglePin);
  const [ready, setReady] = useState(false);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hydrate exactly once
    startedRef.current = true;
    loadPinnedWidgets()
      .then(setPinned)
      .catch(() => undefined) // resilient: SQLite failure → store-only, never throws (§7.3)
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
