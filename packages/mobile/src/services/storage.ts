import * as SQLite from 'expo-sqlite';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { guestReason } from '@/services/car_data_guard';
import {
  CREATE_DID_TIMESTAMP_INDEX_SQL,
  CREATE_READINGS_TABLE_SQL,
  CREATE_TIMESTAMP_INDEX_SQL,
  DB_NAME,
  READINGS_TABLE
} from '@/db/schema';
import { rowToReading, type ReadingRow } from '@/lib/reading_retention';

export type { PersistedReading } from '@/lib/reading_retention';
import type { PersistedReading } from '@/lib/reading_retention';

/** Lazily-opened singleton DB handle (open is cheap + synchronous). */
const db = SQLite.openDatabase(DB_NAME);

/**
 * Promise wrapper around expo-sqlite's callback-based executeSql (v11).
 * Single choke point for all SQL: every public fn below builds on this.
 * Rejects on SQL error so callers can decide the resilience policy (SRP) —
 * this layer never swallows failures.
 * @param sql SQL statement (may contain ? placeholders).
 * @param params Positional bind values.
 */
function execAsync(
  sql: string,
  params: (string | number)[] = []
): Promise<SQLite.SQLResultSet> {
  return new Promise((resolve, reject) => {
    db.transaction((tx) => {
      tx.executeSql(
        sql,
        params,
        (_tx, result) => resolve(result),
        (_tx, error) => {
          reject(error);
          return true; // rollback the transaction on error
        }
      );
    });
  });
}

/** Creates the readings table + indexes if absent. Idempotent. Call once on startup. */
export async function initDatabase(): Promise<void> {
  await execAsync(CREATE_READINGS_TABLE_SQL);
  await execAsync(CREATE_TIMESTAMP_INDEX_SQL);
  await execAsync(CREATE_DID_TIMESTAMP_INDEX_SQL);
}

/**
 * Persists one reading. Timestamp defaults to now (epoch ms). Fire-and-forget
 * friendly: the caller should .catch() — this never blocks the UI.
 * @param reading The HTTP reading DTO to store.
 * @param timestampMs Epoch-ms timestamp (default Date.now()).
 */
export async function insertReading(
  reading: SensorReadingResponseDTO,
  timestampMs: number = Date.now()
): Promise<void> {
  if (guestReason() !== null) return;
  await execAsync(
    `INSERT INTO ${READINGS_TABLE} (did, value, unit, timestamp) VALUES (?, ?, ?, ?)`,
    [reading.did, reading.value, reading.unit, timestampMs]
  );
}

/**
 * Returns the most recent readings of one sensor in ASC (chronological) order, ready to seed
 * the LineChart. Fetches newest N via DESC+LIMIT then reverses to ASC.
 * @param did Sensor key the readings were stored with.
 * @param limit Max rows (default 100 — matches the in-memory buffer cap).
 */
export async function getRecentReadings(did: string, limit: number = 100): Promise<PersistedReading[]> {
  const result = await execAsync(
    `SELECT id, did, value, unit, timestamp FROM ${READINGS_TABLE}
     WHERE did = ? ORDER BY timestamp DESC LIMIT ?`,
    [did, limit]
  );
  const rows = result.rows._array as ReadingRow[];
  return rows.map(rowToReading).reverse();
}

/**
 * Deletes readings strictly older than `cutoffMs`. Returns rows removed.
 * The 7-day policy lives in lib/reading_retention (cutoffMs); this just executes.
 * @param cutoffMs Epoch-ms threshold; rows with timestamp < cutoffMs are purged.
 */
export async function deleteOlderThan(cutoffMs: number): Promise<number> {
  const result = await execAsync(
    `DELETE FROM ${READINGS_TABLE} WHERE timestamp < ?`,
    [cutoffMs]
  );
  return result.rowsAffected;
}
