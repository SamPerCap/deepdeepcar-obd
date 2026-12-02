import { create } from 'zustand';
import { DEFAULT_PINNED, MAX_WIDGETS } from '@/lib/sensor_display_catalog';

/**
 * Estado reactivo puro de los widgets anclados (RF5/CA8). Reactividad
 * cross-pantalla (Home ↔ TelemetryAdvanced sin recargar). NO toca SQLite —
 * la persistencia vive en widget_repository.ts (SRP); el puente es usePinnedWidgets.
 */
export interface WidgetStoreState {
  pinned: string[]; // inicial = [...DEFAULT_PINNED] (grid renderiza aun sin hidratar)
  setPinned: (dids: string[]) => void;
  togglePin: (did: string) => void; // respeta MAX_WIDGETS; unpin siempre permitido
}

export const useWidgetStore = create<WidgetStoreState>((set) => ({
  pinned: [...DEFAULT_PINNED],

  setPinned: (dids) => set({ pinned: dids }),

  togglePin: (did) =>
    set((state) => {
      if (state.pinned.includes(did)) {
        return { pinned: state.pinned.filter((d) => d !== did) };
      }
      if (state.pinned.length >= MAX_WIDGETS) {
        return state; // límite alcanzado: no-op
      }
      return { pinned: [...state.pinned, did] };
    })
}));
