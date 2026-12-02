import { execAsync, execBatchAsync, initConnectionTables } from '@/db/database';
import { APP_LOGS_TABLE } from '@/db/schema';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Forma de escritura (logger → repo). meta se serializa a JSON string nullable. */
export interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  meta?: Record<string, unknown>;
  timestamp: number; // epoch ms (lo pone el logger con Date.now())
}

/** Forma de lectura (repo → pantalla): LogEntry + id de fila para la key de React. */
export interface StoredLogEntry extends LogEntry {
  id: number;
}

/** Retención (RF2): 3 días de antigüedad Y tope duro de LOG_MAX_ROWS filas (lo que se alcance primero). */
export const LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000; // 259_200_000
export const LOG_MAX_ROWS = 20000; // SPEC 0054 RF9: una fila por petición ELM327

interface LogRow {
  id: number;
  level: string;
  tag: string;
  message: string;
  meta: string | null;
  timestamp: number;
}

/** Mapea una fila SQL → StoredLogEntry con JSON.parse defensivo de `meta`. */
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

/** R1 (auditoría 2026-11-29): el logger encola y se escribe por lotes en una sola transacción. */
export const LOG_BATCH_SIZE = 25;
export const LOG_FLUSH_MS = 1000;
/** R2: además de al arrancar, se purga cada N filas escritas (con ~8 logs/s, ~1 min). */
export const LOG_PURGE_EVERY = 500;

let buffer: LogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let writtenSincePurge = 0;

/** Encola una entrada; se vuelca al llegar a LOG_BATCH_SIZE o tras LOG_FLUSH_MS. Nunca lanza. */
export function enqueueLog(entry: LogEntry): void {
  buffer.push(entry);
  if (buffer.length >= LOG_BATCH_SIZE) {
    void flushLogs();
  } else if (!flushTimer) {
    flushTimer = setTimeout(() => void flushLogs(), LOG_FLUSH_MS);
  }
}

/** Escribe lo encolado en una transacción. Ante fallo SQL descarta el lote (el log nunca rompe la app). */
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
    /* descartado: housekeeping de logs */
  }
}

/** Solo tests: vacía cola, timer y contador. */
export function resetLogQueueForTests(): void {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  buffer = [];
  writtenSincePurge = 0;
}

/** Inserta una entrada. PROPAGA en fallo SQL (el logger la traga con .catch — SRP: el repo no decide política). */
export async function insertLog(entry: LogEntry): Promise<void> {
  await initConnectionTables();
  await execAsync(INSERT_SQL, insertParams(entry));
}

/** Últimos `limit` registros (timestamp DESC, id DESC). Filtro opcional por nivel. Resiliente: [] ante fallo SQL. */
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

/** Purga por antigüedad y por tope de filas. `now` inyectable para tests. Resiliente: nunca lanza. */
export async function purgeOld(now: number = Date.now()): Promise<void> {
  try {
    await initConnectionTables();
    await execAsync(`DELETE FROM ${APP_LOGS_TABLE} WHERE timestamp < ?`, [now - LOG_RETENTION_MS]);
    await execAsync(
      `DELETE FROM ${APP_LOGS_TABLE} WHERE id NOT IN (SELECT id FROM ${APP_LOGS_TABLE} ORDER BY id DESC LIMIT ?)`,
      [LOG_MAX_ROWS]
    );
  } catch {
    /* housekeeping, nunca lanza */
  }
}
