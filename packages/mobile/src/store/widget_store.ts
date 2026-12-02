import { create } from 'zustand';
import { DEFAULT_PINNED, MAX_WIDGETS } from '@/lib/sensor_display_catalog';

/**
 * Pure reactive state of the pinned widgets (RF5/CA8). Cross-screen
 * reactivity (Home ↔ TelemetryAdvanced without reloading). Does NOT touch SQLite —
 * persistence lives in widget_repository.ts (SRP); the bridge is usePinnedWidgets.
 */
export interface WidgetStoreState {
  pinned: string[]; // initial = [...DEFAULT_PINNED] (grid renders even before hydration)
  setPinned: (dids: string[]) => void;
  togglePin: (did: string) => void; // respects MAX_WIDGETS; unpin always allowed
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
        return state; // limit reached: no-op
      }
      return { pinned: [...state.pinned, did] };
    })
}));
