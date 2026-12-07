import { create } from 'zustand';
import { DEFAULT_PINNED } from '@/lib/sensor_display_catalog';
import { pinRef, unpinRef, type PinSize } from '@/lib/live_pins';
import { loadLivePins, saveLivePins } from '@/services/live_pins_repository';

/**
 * SPEC 0074 — «Fijar en En vivo»: the one reactive list of pinned sensors (large widgets + small
 * tiles), shared by every screen, with write-through persistence. Replaces the pre-0074 widget
 * store (pins) and favourites store (stars).
 */
export interface LivePinsState {
  large: string[]; // initial = DEFAULT_PINNED so En vivo renders before hydration
  small: string[];
  hydrated: boolean;
  /** False when the stored pins could not be read: changes stay in memory so they never overwrite them. */
  persisted: boolean;
  hydrate: () => Promise<void>;
  /** False when nothing changed (same size, or large with 3 large). Before hydration it waits for the load and returns true (queued). */
  pin: (ref: string, size: PinSize) => boolean;
  unpin: (ref: string) => void;
  /** Row/tile toggle decided on the loaded lists: unpinned → small; pinned at any size → unpinned. */
  toggleSmall: (ref: string) => void;
}

/** One load in flight even if several screens mount at once. */
let hydrating: Promise<void> | null = null;

export const useLivePinsStore = create<LivePinsState>((set, get) => {
  /** A change before the load would save a list without the stored pins: load first, then apply. */
  const afterHydration = (apply: () => void): boolean => {
    if (get().hydrated) return false;
    void get().hydrate().then(apply);
    return true;
  };
  const commit = (large: readonly string[], small: readonly string[]): void => {
    set({ large: [...large], small: [...small] });
    if (get().persisted) void saveLivePins({ large, small });
  };
  return {
    large: [...DEFAULT_PINNED],
    small: [],
    hydrated: false,
    persisted: true,
    hydrate: () => {
      if (get().hydrated) return Promise.resolve();
      hydrating ??= loadLivePins()
        .then((pins) => {
          if (!get().hydrated) set({ large: [...pins.large], small: [...pins.small], hydrated: true, persisted: pins.persisted });
        })
        .finally(() => {
          hydrating = null;
        });
      return hydrating;
    },
    pin: (ref, size) => {
      if (afterHydration(() => get().pin(ref, size))) return true;
      const { pins, changed } = pinRef(get(), ref, size);
      if (changed) commit(pins.large, pins.small);
      return changed;
    },
    toggleSmall: (ref) => {
      if (afterHydration(() => get().toggleSmall(ref))) return;
      if (get().large.includes(ref) || get().small.includes(ref)) get().unpin(ref);
      else get().pin(ref, 'small');
    },
    unpin: (ref) => {
      if (afterHydration(() => get().unpin(ref))) return;
      const pins = unpinRef(get(), ref);
      if (pins.large.length !== get().large.length || pins.small.length !== get().small.length) commit(pins.large, pins.small);
    }
  };
});

/** Tests only: back to the pre-hydration state. */
export function resetLivePinsStoreForTests(): void {
  hydrating = null;
  useLivePinsStore.setState({ large: [...DEFAULT_PINNED], small: [], hydrated: false, persisted: true });
}
