import { useContext, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { NavigationContext } from '@react-navigation/native';

/**
 * true solo si la pantalla tiene el foco de navegación Y la app está en primer plano (R3,
 * auditoría 2026-11-29): las pantallas tapadas por otra o con la app en segundo plano no deben
 * competir por el canal ELM327. Fuera de un navegador (tests de pantalla sueltos) se asume foco.
 */
export function usePollingActive(): boolean {
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState<boolean>(() => navigation?.isFocused() ?? true);
  const [appActive, setAppActive] = useState<boolean>(() => AppState.currentState !== 'background');

  useEffect(() => {
    if (!navigation) return undefined;
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s: AppStateStatus) => setAppActive(s === 'active'));
    return () => sub.remove();
  }, []);

  return focused && appActive;
}
