/**
 * Pure retention policy + row-mapping helpers for local persistence (SPEC 0007).
 * No IO, no JSX — the verifiable core of CA2 (offline history) and CA3 (7-day purge).
 */

/** Default retention window: readings older than this are purged on startup. */
export const RETENTION_DAYS = 7;

/** Milliseconds in a day. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A single reading as persisted in / read back from SQLite.
 * `id` is SQLite's autoincrement PK; `timestamp` is epoch-ms (client clock).
 * Local to mobile (never crosses the wire) — hence not in @deepdeepcar/shared.
 */
export interface PersistedReading {
  id: number;
  did: string;
  value: number;
  unit: string;
  timestamp: number;
}

/** Shape of a raw SQLite row for a reading (all columns as stored). */
export interface ReadingRow {
  id: number;
  did: string;
  value: number;
  unit: string;
  timestamp: number;
}

/**
 * Maps a raw SQLite row to a typed PersistedReading. Pure, total.
 * @param row Raw row from a SELECT on sensor_readings.
 */
export function rowToReading(row: ReadingRow): PersistedReading {
  return {
    id: row.id,
    did: row.did,
    value: row.value,
    unit: row.unit,
    timestamp: row.timestamp
  };
}

/**
 * The cutoff epoch-ms: readings with timestamp strictly below this are expired.
 * @param nowMs Current time (epoch ms).
 * @param days Retention window in days (default RETENTION_DAYS).
 */
export function cutoffMs(nowMs: number, days: number = RETENTION_DAYS): number {
  return nowMs - days * DAY_MS;
}

/**
 * True if a reading at `timestampMs` is older than the retention window.
 * @param timestampMs Reading time (epoch ms).
 * @param nowMs Current time (epoch ms).
 * @param days Retention window in days (default RETENTION_DAYS).
 */
export function isExpired(
  timestampMs: number,
  nowMs: number,
  days: number = RETENTION_DAYS
): boolean {
  return timestampMs < cutoffMs(nowMs, days);
}

/**
 * Extracts just the numeric values (for the LineChart), preserving order.
 * @param readings Readings in the order they should appear on the chart.
 */
export function toValues(readings: PersistedReading[]): number[] {
  return readings.map((r) => r.value);
}
