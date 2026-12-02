import * as Haptics from 'expo-haptics';

/**
 * Respuesta táctil con significado (auditoría UI 2026-12, #8): una por evento,
 * siempre acompañando a lo que ya se ve en pantalla, nunca como único aviso.
 * Las alertas de conducción y el «ARRANCA AHORA» siguen con `Vibration` y su
 * patrón largo: tienen que notarse con el móvil en el soporte.
 * Nunca lanza: un fallo del motor de vibración no debe romper la acción.
 */
function fire(p: () => Promise<void>): void {
  try {
    p().catch(() => undefined);
  } catch {
    // Sin módulo nativo (tests, web): silencio.
  }
}

/** Una lectura o comprobación terminó con resultado. */
export function hapticSuccess(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** Una lectura o comprobación falló. */
export function hapticError(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
