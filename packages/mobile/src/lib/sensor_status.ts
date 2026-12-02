/**
 * Pure, stateless sensor-reading helpers (no JSX, no React, no IO).
 * Kept in lib/ so they can be unit-tested in isolation and reused by any
 * component. See SPEC 0006 RF3/RF5.
 */

export type ReadingStatus = 'OK' | 'Warning' | 'Error';

/**
 * Classifies a reading into a 3-state severity.
 * - Error: outside the hard physical limits [2, 25], or NaN.
 * - Warning: within physical limits but outside the sensor's normal range.
 * - OK: inside the normal range.
 *
 * @param value The measured value (bar).
 * @param range The sensor's normal [min, max] operating range.
 */
export function classifyReading(value: number, range: [number, number]): ReadingStatus {
  if (Number.isNaN(value) || value < 2 || value > 25) {
    return 'Error';
  }
  const [min, max] = range;
  if (value < min || value > max) {
    return 'Warning';
  }
  return 'OK';
}

/**
 * Appends a value to a rolling history buffer, keeping at most `max` points
 * (oldest discarded). Immutable: returns a new array so React re-renders
 * cleanly. Hard cap guarantees the buffer never grows without bound.
 *
 * @param buffer Current history.
 * @param value New reading to append.
 * @param max Maximum retained points (default 100).
 */
export function pushReading(buffer: number[], value: number, max: number = 100): number[] {
  return [...buffer, value].slice(-max);
}

/** Lectura con su hora de llegada (ms). Las series de widgets la llevan para dibujar los cortes como huecos (UI paso 8). */
export interface TimedPoint {
  tMs: number;
  value: number;
}

/** pushReading con tiempo: ventana fija de `max` puntos, inmutable. */
export function pushTimedReading(buffer: readonly TimedPoint[], value: number, tMs: number, max: number = 100): TimedPoint[] {
  return [...buffer, { tMs, value }].slice(-max);
}
