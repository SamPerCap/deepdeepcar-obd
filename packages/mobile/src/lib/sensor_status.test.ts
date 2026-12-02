/**
 * SPEC 0006 (Real-time Dashboard) — sensor_status pure functions.
 *
 * Smoke suite (lightweight per user's priority): covers the classification
 * thresholds (CA4) and the history buffer cap (CA5), no exhaustive edge-case
 * matrix.
 */
import { classifyReading, pushReading } from './sensor_status';

describe('classifyReading (CA4)', () => {
  it('returns "OK" when value is within the normal range', () => {
    expect(classifyReading(10, [5, 16])).toBe('OK');
  });

  it('returns "Warning" when value is outside range but within [2,25]', () => {
    expect(classifyReading(20, [5, 16])).toBe('Warning');
  });

  it('returns "Error" when value is below the hard physical limit (<2)', () => {
    expect(classifyReading(1, [5, 16])).toBe('Error');
  });

  it('returns "Error" when value is above the hard physical limit (>25)', () => {
    expect(classifyReading(30, [5, 16])).toBe('Error');
  });

  it('returns "Error" when value is NaN', () => {
    expect(classifyReading(NaN, [5, 16])).toBe('Error');
  });
});

describe('pushReading (CA5)', () => {
  it('appends a value to the buffer', () => {
    expect(pushReading([1, 2, 3], 4)).toEqual([1, 2, 3, 4]);
  });

  it('discards the oldest point once the buffer exceeds 100 entries', () => {
    const buffer = Array.from({ length: 100 }, (_, i) => i);
    const result = pushReading(buffer, 999);

    expect(result.length).toBe(100);
    expect(result[0]).toBe(1); // oldest (0) discarded
    expect(result[result.length - 1]).toBe(999);
  });

  it('never exceeds the configured max length', () => {
    let buffer: number[] = [];
    for (let i = 0; i < 150; i++) {
      buffer = pushReading(buffer, i);
    }
    expect(buffer.length).toBeLessThanOrEqual(100);
  });
});
