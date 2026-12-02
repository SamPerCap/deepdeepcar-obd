import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * true si el sistema tiene activado «Quitar animaciones» (Android) / Reducir
 * movimiento (iOS). Con él activo la UI conserva opacidad y color, pero no
 * escala ni desplaza (auditoría UI 2026-12, #6).
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let alive = true;
    // Promise.resolve: algunos mocks de test devuelven undefined en vez de una promesa.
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
