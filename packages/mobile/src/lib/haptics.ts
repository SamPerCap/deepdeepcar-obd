import * as Haptics from 'expo-haptics';

/**
 * Haptic feedback with meaning (UI audit 2026-12, #8): one per event,
 * always accompanying what is already visible on screen, never as the only warning.
 * The driving alerts and the «ARRANCA AHORA» keep using `Vibration` and its
 * long pattern: they must be noticeable with the phone in its holder.
 * Never throws: a failure of the vibration motor must not break the action.
 */
function fire(p: () => Promise<void>): void {
  try {
    p().catch(() => undefined);
  } catch {
    // No native module (tests, web): silence.
  }
}

/** A reading or check finished with a result. */
export function hapticSuccess(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}

/** A reading or check failed. */
export function hapticError(): void {
  fire(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error));
}
