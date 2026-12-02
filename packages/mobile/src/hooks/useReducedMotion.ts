import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * true if the system has «Quitar animaciones» (Android) / Reduce
 * motion (iOS) enabled. With it active the UI keeps opacity and color, but does not
 * scale or displace (UI audit 2026-12, #6).
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    // Promise.resolve: some test mocks return undefined instead of a promise.
    Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.())
      .then((v) => Boolean(v))
      .then((v) => { if (alive) setReduced(v); })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return reduced;
}
