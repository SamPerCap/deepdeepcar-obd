import { Easing } from 'react-native';

/**
 * Movimiento de la UI (auditoría UI 2026-12, criterios de Emil Kowalski):
 * respuestas cortas, ease-out al entrar, salida más rápida que la entrada y
 * nada de animación en lo que se repite cada segundo (lecturas, pestañas).
 */
export const motion = {
  /** Feedback de pulsación: escala y opacidad mientras el dedo está encima. */
  pressScale: 0.97,
  pressOpacity: 0.75,
  pressInMs: 100,
  pressOutMs: 150,
  /** Aparición de bloques poco frecuentes (banner, resultado, etapas). */
  enterMs: 220,
  exitMs: 150,
  /** Desplazamiento vertical de entrada (dp). */
  enterOffset: 8,
} as const;

/** cubic-bezier(0.23, 1, 0.32, 1): ease-out fuerte para entradas. */
export const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
