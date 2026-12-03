import { useCallback, useEffect, useMemo } from 'react';
import { useExplorerFavorites } from '@/store/explorer_favorites_store';

export interface UseFavorites {
  favorites: string[];
  isFavorite: (key: string) => boolean;
  toggle: (key: string) => void;
}

/**
 * SPEC 0058: favourites from any screen (Sensores, Live, Dashboard, Home).
 * Hydrates the shared store once from SQLite; `toggle` is write-through.
 */
export function useFavorites(): UseFavorites {
  const favorites = useExplorerFavorites((s) => s.favorites);
  const toggle = useExplorerFavorites((s) => s.toggle);
  const hydrate = useExplorerFavorites((s) => s.hydrate);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const set = useMemo(() => new Set(favorites), [favorites]);
  const isFavorite = useCallback((key: string) => set.has(key), [set]);
  return { favorites, isFavorite, toggle };
}
