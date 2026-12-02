import { create } from 'zustand';
import { loadExplorerFavorites, saveExplorerFavorites } from '@/services/explorer_favorites_repository';

/** UI paso 4: favoritos del Explorador. Estado reactivo con persistencia write-through. */
export interface ExplorerFavoritesState {
  favorites: string[];
  hydrated: boolean;
  hydrate: () => Promise<void>;
  toggle: (key: string) => void;
}

export const useExplorerFavorites = create<ExplorerFavoritesState>((set, get) => ({
  favorites: [],
  hydrated: false,
  hydrate: async () => {
    if (get().hydrated) return;
    const favorites = await loadExplorerFavorites();
    set({ favorites, hydrated: true });
  },
  toggle: (key) => {
    const current = get().favorites;
    const favorites = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    set({ favorites });
    void saveExplorerFavorites(favorites);
  }
}));
