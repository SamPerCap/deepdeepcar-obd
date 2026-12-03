import { create } from 'zustand';
import { loadExplorerFavorites, saveExplorerFavorites } from '@/services/explorer_favorites_repository';

/**
 * UI step 4: Explorer favourites. Reactive state with write-through persistence.
 * SPEC 0058: the single favourites list of the app (Sensores, Live, Dashboard, Home).
 */
export interface ExplorerFavoritesState {
  favorites: string[];
  hydrated: boolean;
  hydrate: () => Promise<void>;
  toggle: (key: string) => void;
}

/** One load in flight even if several screens mount at once. */
let hydrating: Promise<void> | null = null;

export const useExplorerFavorites = create<ExplorerFavoritesState>((set, get) => ({
  favorites: [],
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return Promise.resolve();
    hydrating ??= loadExplorerFavorites()
      .then((favorites) => {
        if (!get().hydrated) set({ favorites, hydrated: true });
      })
      .finally(() => {
        hydrating = null;
      });
    return hydrating;
  },
  toggle: (key) => {
    // SPEC 0058: starring before the load finished would save a list without the stored
    // favourites (write-through overwrites them): load first, then toggle.
    if (!get().hydrated) {
      void get().hydrate().then(() => get().toggle(key));
      return;
    }
    const current = get().favorites;
    const favorites = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    set({ favorites });
    void saveExplorerFavorites(favorites);
  }
}));
