/**
 * SPEC 0059 RF3 — how much the accelerator pedal is pressed, 0..100 %.
 *
 * The pedal PIDs (0x49 D, 0x4A E) report the sensor voltage as a fraction of the reference, so
 * they never read 0 % foot-off nor 100 % floored (OBDb 2023 Ibiza: 0x49 14.1 % / 72.9 %,
 * 0x4A 13.7 % / 76.1 %). This rescales the raw percent between the rest and full values learned
 * from the car's own readings. Pure: persistence lives in services/pedal_calibration_repository.ts.
 */

/** Learned extremes of one pedal signal. null = nothing seen yet. Only ever widens. */
export interface PedalCalibration {
  readonly minSeen: number | null;
  readonly maxSeen: number | null;
}

export const EMPTY_PEDAL_CALIBRATION: PedalCalibration = { minSeen: null, maxSeen: null };

/** Used until the car has shown its own extremes. */
export const DEFAULT_PEDAL_REST = 14;
export const DEFAULT_PEDAL_FULL = 80;
/** A learned full value counts only once it is this far above rest (a partial press is not «full»). */
export const MIN_PEDAL_SPAN = 40;

/** Catalog refs of the pedal signals that get a «Pisado» line. */
export const PEDAL_REFS = ['PID:49', 'PID:4A'] as const;
export type PedalRef = (typeof PEDAL_REFS)[number];

export function isPedalRef(ref: string): ref is PedalRef {
  return (PEDAL_REFS as readonly string[]).includes(ref);
}

function isValidRaw(raw: number): boolean {
  return Number.isFinite(raw) && raw >= 0 && raw <= 100;
}

/** Widens the calibration with one raw reading; invalid readings leave it as is (same object). */
export function observePedal(calibration: PedalCalibration, raw: number): PedalCalibration {
  if (!isValidRaw(raw)) return calibration;
  const minSeen = calibration.minSeen === null ? raw : Math.min(calibration.minSeen, raw);
  const maxSeen = calibration.maxSeen === null ? raw : Math.max(calibration.maxSeen, raw);
  if (minSeen === calibration.minSeen && maxSeen === calibration.maxSeen) return calibration;
  return { minSeen, maxSeen };
}

/**
 * Rest = lowest raw seen (default 14 %). Full = highest raw seen once it is MIN_PEDAL_SPAN above
 * rest; until then the default 80 % (or rest + span, for a sensor that rests unusually high).
 * Always full − rest ≥ MIN_PEDAL_SPAN, so the division below never blows up.
 */
export function pedalRange(calibration: PedalCalibration): { rest: number; full: number } {
  const rest = calibration.minSeen ?? DEFAULT_PEDAL_REST;
  const learnedFull = calibration.maxSeen;
  const full =
    learnedFull !== null && learnedFull - rest >= MIN_PEDAL_SPAN ? learnedFull : Math.max(DEFAULT_PEDAL_FULL, rest + MIN_PEDAL_SPAN);
  return { rest, full };
}

/** (raw − rest) / (full − rest) × 100, clamped to 0..100. */
export function pedalTravel(rawPercent: number, calibration: PedalCalibration): number {
  const { rest, full } = pedalRange(calibration);
  const travel = ((rawPercent - rest) / (full - rest)) * 100;
  if (!Number.isFinite(travel)) return 0;
  return Math.min(100, Math.max(0, travel));
}

/** «Pisado: 37 %» (UI text, Spanish). */
export function pedalTravelText(rawPercent: number, calibration: PedalCalibration): string {
  return `Pisado: ${Math.round(pedalTravel(rawPercent, calibration))} %`;
}
