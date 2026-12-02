import { Easing } from 'react-native';

/**
 * UI motion (UI audit 2026-12, Emil Kowalski criteria):
 * short responses, ease-out on enter, exit faster than enter and
 * no animation on what repeats every second (readings, tabs).
 */
export const motion = {
  /** Press feedback: scale and opacity while the finger is on top. */
  pressScale: 0.97,
  pressOpacity: 0.75,
  pressInMs: 100,
  pressOutMs: 150,
  /** Appearance of infrequent blocks (banner, result, stages). */
  enterMs: 220,
  exitMs: 150,
  /** Vertical entry offset (dp). */
  enterOffset: 8,
} as const;

/** cubic-bezier(0.23, 1, 0.32, 1): strong ease-out for entrances. */
export const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
