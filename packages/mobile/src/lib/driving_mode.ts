/** Audit P1-17 — driving mode by speed (PID 0D), with hysteresis so it does not flicker in traffic jams. */
export const DRIVING_ENTER_KMH = 5;
export const DRIVING_EXIT_KMH = 1;

export function nextDrivingState(driving: boolean, speedKmh: number | null): boolean {
  if (speedKmh === null) return driving;
  return driving ? speedKmh > DRIVING_EXIT_KMH : speedKmh > DRIVING_ENTER_KMH;
}

export const DRIVING_BLOCKED_MESSAGE = 'En marcha: detén el coche para usar esto.';

/**
 * SPEC 0060 — co-pilot mode: a passenger may lift every driving restriction.
 * An action gated by driving mode is blocked only while driving and with the mode off.
 */
export function isDrivingRestricted(driving: boolean, copilot: boolean): boolean {
  return driving && !copilot;
}

export const COPILOT_WARNING = 'Solo si vas de pasajero: quien conduce no debe usar el móvil.';
