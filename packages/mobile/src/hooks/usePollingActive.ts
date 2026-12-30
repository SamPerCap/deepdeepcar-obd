import { useContext, useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { useDrivingRestricted } from '@/store/driving_store';

/**
 * true only if the screen has navigation focus AND the app is in the foreground (R3,
 * audit 2026-11-29): screens covered by another one or with the app in the background must not
 * compete for the ELM327 channel. Outside a navigator (standalone screen tests) focus is assumed.
 * SPEC 0088: also false under the driving lock; only the panel drawn on it passes `underLock`.
 */
export function usePollingActive({ underLock = false }: { underLock?: boolean } = {}): boolean {
  const locked = useDrivingRestricted();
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

  return focused && appActive && (underLock || !locked);
}
