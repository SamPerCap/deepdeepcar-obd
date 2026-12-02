/**
 * SPEC 0007 (Local Data Persistence) — reading_retention pure functions.
 *
 * Lightweight per the user's priority (personal-use app): covers the
 * retention-window boundary (CA3) and the row/value mapping helpers (CA2),
 * no exhaustive edge-case matrix.
 */
import { isExpired, cutoffMs, rowToReading, toValues } from './reading_retention';
import type { ReadingRow } from './reading_retention';

describe('isExpired (CA3)', () => {
  const now = 1_700_000_000_000;
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  it('returns false when the reading is exactly within the 7-day window', () => {
    expect(isExpired(now - sevenDaysMs, now)).toBe(false);
  });

  it('returns true when the reading is just past the 7-day window (7d + 1ms)', () => {
    expect(isExpired(now - sevenDaysMs - 1, now)).toBe(true);
  });

  it('respects a custom retention window in days', () => {
    const oneDayMs = 24 * 60 * 60 * 1000;
    expect(isExpired(now - oneDayMs - 1, now, 1)).toBe(true);
    expect(isExpired(now - oneDayMs + 1, now, 1)).toBe(false);
  });
});

describe('cutoffMs (CA3)', () => {
  it('computes now minus 7 days in ms by default', () => {
    const now = 1_700_000_000_000;
    expect(cutoffMs(now)).toBe(now - 604_800_000);
  });

  it('respects a custom days argument', () => {
    const now = 1_700_000_000_000;
    const oneDayMs = 24 * 60 * 60 * 1000;
    expect(cutoffMs(now, 1)).toBe(now - oneDayMs);
  });
});

describe('rowToReading (CA2)', () => {
  it('maps a raw SQLite row to a typed PersistedReading', () => {
    const row: ReadingRow = { id: 1, did: 'IDE00193', value: 12, unit: 'bar', timestamp: 100 };
    expect(rowToReading(row)).toEqual({
      id: 1,
      did: 'IDE00193',
      value: 12,
      unit: 'bar',
      timestamp: 100
    });
  });
});

describe('toValues (CA2)', () => {
  it('extracts numeric values preserving order', () => {
    const readings = [
      { id: 1, did: 'IDE00193', value: 5, unit: 'bar', timestamp: 100 },
      { id: 2, did: 'IDE00193', value: 12, unit: 'bar', timestamp: 200 }
    ];
    expect(toValues(readings)).toEqual([5, 12]);
  });

  it('returns an empty array for an empty input', () => {
    expect(toValues([])).toEqual([]);
  });
});
