import { execAsync, execBatchAsync, initConnectionTables } from '@/db/database';
import { APP_LOGS_TABLE } from '@/db/schema';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Write shape (logger → repo). meta is serialised to a nullable JSON string. */
export interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  meta?: Record<string, unknown>;
  timestamp: number; // epoch ms (set by the logger with Date.now())
}

/** Read shape (repo → screen): LogEntry + row id for the React key. */
export interface StoredLogEntry extends LogEntry {
  id: number;
}

/** Retention (RF2): 3 days old AND hard cap of LOG_MAX_ROWS rows (whichever is reached first). */
export const LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000; // 259_200_000
export const LOG_MAX_ROWS = 20000; // SPEC 0054 RF9; since SPEC 0080 RF2: every tag except elm327_io
/** SPEC 0080 RF2: the per-request IO rows. */
export const LOG_IO_TAG = 'elm327_io';
/**
 * SPEC 0080 RF2: IO rows get their own cap, sized for a long drive. Recording 42 (2026-12-16) ran at
 * 14-15 req/s, so 20,000 rows held 23 minutes; 40,000 hold about 45 minutes at that rate. The
 * bundle leaves out the IO rows of a session whose whole trace travels (diagnostics_export).
 */
export const LOG_IO_MAX_ROWS = 40000;

interface LogRow {
  id: number;
  level: string;
  tag: string;
  message: string;
  meta: string | null;
  timestamp: number;
}

/** Maps a SQL row → StoredLogEntry with defensive JSON.parse of `meta`. */
function rowToEntry(row: LogRow): StoredLogEntry {
  let meta: Record<string, unknown> | undefined;
  if (row.meta) {
    try {
      meta = JSON.parse(row.meta) as Record<string, unknown>;
    } catch {
      meta = undefined;
    }
  }
  return { id: row.id, level: row.level as LogLevel, tag: row.tag, message: row.message, meta, timestamp: row.timestamp };
}

const INSERT_SQL = `INSERT INTO ${APP_LOGS_TABLE} (level, tag, message, meta, timestamp) VALUES (?, ?, ?, ?, ?)`;
function insertParams(e: LogEntry): (string | number | null)[] {
  return [e.level, e.tag, e.message, e.meta ? JSON.stringify(e.meta) : null, e.timestamp];
}

/** R1 (audit 2026-11-29): the logger queues and writes in batches in a single transaction. */
export const LOG_BATCH_SIZE = 25;
export const LOG_FLUSH_MS = 1000;
/** R2: besides at startup, purges every N rows written (at ~8 logs/s, ~1 min). */
export const LOG_PURGE_EVERY = 500;

let buffer: LogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let writtenSincePurge = 0;

/** Queues an entry; flushed on reaching LOG_BATCH_SIZE or after LOG_FLUSH_MS. Never throws. */
export function enqueueLog(entry: LogEntry): void {
  buffer.push(entry);
  if (buffer.length >= LOG_BATCH_SIZE) {
    void flushLogs();
  } else if (!flushTimer) {
    flushTimer = setTimeout(() => void flushLogs(), LOG_FLUSH_MS);
  }
}

/** Writes what is queued in one transaction. On SQL failure drops the batch (the log never breaks the app). */
export async function flushLogs(): Promise<void> {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  try {
    await initConnectionTables();
    await execBatchAsync(batch.map((e) => ({ sql: INSERT_SQL, params: insertParams(e) })));
    writtenSincePurge += batch.length;
    if (writtenSincePurge >= LOG_PURGE_EVERY) {
      writtenSincePurge = 0;
      await purgeOld();
    }
  } catch {
    /* discarded: log housekeeping */
  }
}

/** Tests only: empties queue, timer and counter. */
export function resetLogQueueForTests(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  buffer = [];
  writtenSincePurge = 0;
}

/** Inserts an entry. PROPAGATES on SQL failure (the logger swallows it with .catch — SRP: the repo does not decide policy). */
export async function insertLog(entry: LogEntry): Promise<void> {
  await initConnectionTables();
  await execAsync(INSERT_SQL, insertParams(entry));
}

/** Last `limit` records (timestamp DESC, id DESC). Optional level filter. Resilient: [] on SQL failure. */
export async function getRecentLogs(limit: number, levelFilter?: LogLevel): Promise<StoredLogEntry[]> {
  try {
    await initConnectionTables();
    const result = levelFilter
      ? await execAsync(
          `SELECT id, level, tag, message, meta, timestamp FROM ${APP_LOGS_TABLE} WHERE level = ? ORDER BY timestamp DESC, id DESC LIMIT ?`,
          [levelFilter, limit]
        )
      : await execAsync(
          `SELECT id, level, tag, message, meta, timestamp FROM ${APP_LOGS_TABLE} ORDER BY timestamp DESC, id DESC LIMIT ?`,
          [limit]
        );
    return (result.rows._array as LogRow[]).map(rowToEntry);
  } catch {
    return [];
  }
}

/** Records with id > `afterId` (newest `limit`, id DESC). Resilient: [] on SQL failure. */
export async function getLogsAfter(afterId: number, limit: number): Promise<StoredLogEntry[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT id, level, tag, message, meta, timestamp FROM ${APP_LOGS_TABLE} WHERE id > ? ORDER BY id DESC LIMIT ?`,
      [afterId, limit]
    );
    return (result.rows._array as LogRow[]).map(rowToEntry);
  } catch {
    return [];
  }
}

/** Purges by age and by row cap. `now` injectable for tests. Resilient: never throws. */
export async function purgeOld(now: number = Date.now()): Promise<void> {
  try {
    await initConnectionTables();
    await execAsync(`DELETE FROM ${APP_LOGS_TABLE} WHERE timestamp < ?`, [now - LOG_RETENTION_MS]);
    // SPEC 0080 RF2: two caps, so a long drive's IO rows never push out the other logs.
    await execAsync(
      `DELETE FROM ${APP_LOGS_TABLE} WHERE tag = ? AND id NOT IN (SELECT id FROM ${APP_LOGS_TABLE} WHERE tag = ? ORDER BY id DESC LIMIT ?)`,
      [LOG_IO_TAG, LOG_IO_TAG, LOG_IO_MAX_ROWS]
    );
    await execAsync(
      `DELETE FROM ${APP_LOGS_TABLE} WHERE tag <> ? AND id NOT IN (SELECT id FROM ${APP_LOGS_TABLE} WHERE tag <> ? ORDER BY id DESC LIMIT ?)`,
      [LOG_IO_TAG, LOG_IO_TAG, LOG_MAX_ROWS]
    );
  } catch {
    /* housekeeping, nunca lanza */
  }
}
