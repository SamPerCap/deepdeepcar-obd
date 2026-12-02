import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE, RECORDING_FRAMES_TABLE, RECORDING_SESSIONS_TABLE } from '@/db/schema';
import {
  SessionTraceSchema,
  type SessionTrace,
  type TraceFrame,
  type TraceHeader
} from '@/core/value_objects/session_trace';
import type { TraceSink } from '@/infrastructure/recording/recording_byte_pipe';

/** SPEC 0044 retención: máximo de sesiones grabadas conservadas. */
export const MAX_RECORDING_SESSIONS = 20;
/** Frames acumulados en memoria antes de volcar a SQLite (un INSERT multi-fila). */
export const FRAME_FLUSH_BATCH = 50;

const RECORDING_ENABLED_KEY = 'recording_enabled';
const DEMO_MODE_KEY = 'demo_mode';

export interface RecordingSummary {
  id: number;
  startedAt: number; // epoch ms
  durationMs: number;
  frameCount: number;
}

interface SessionRow {
  id: number;
  started_at: number;
  duration_ms: number;
  frame_count: number;
  header_json: string;
}

export async function createRecordingSession(header: TraceHeader, startedAt: number = Date.now()): Promise<number> {
  await initConnectionTables();
  const result = await execAsync(
    `INSERT INTO ${RECORDING_SESSIONS_TABLE} (started_at, header_json) VALUES (?, ?)`,
    [startedAt, JSON.stringify(header)]
  );
  return result.insertId as number;
}

async function appendFrames(sessionId: number, frames: TraceFrame[]): Promise<void> {
  if (frames.length === 0) return;
  const placeholders = frames.map(() => '(?, ?, ?, ?, ?)').join(', ');
  const params = frames.flatMap((f) => [sessionId, f.seq, f.tMs, f.dir, f.hex]);
  await execAsync(
    `INSERT OR REPLACE INTO ${RECORDING_FRAMES_TABLE} (session_id, seq, t_ms, dir, hex) VALUES ${placeholders}`,
    params
  );
  const last = frames[frames.length - 1];
  await execAsync(
    `UPDATE ${RECORDING_SESSIONS_TABLE} SET duration_ms = MAX(duration_ms, ?), frame_count = frame_count + ? WHERE id = ?`,
    [last.tMs, frames.length, sessionId]
  );
}

/**
 * Sink SQLite con buffer: vuelca cada FRAME_FLUSH_BATCH frames y en flush()
 * (que RecordingBleBytePipe llama al cerrar). Los volcados se serializan en una
 * cadena de promesas para no reordenar ni solapar transacciones.
 */
export class SqliteTraceSink implements TraceSink {
  private buffer: TraceFrame[] = [];
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly sessionId: number) {}

  append(frame: TraceFrame): Promise<void> | void {
    this.buffer.push(frame);
    if (this.buffer.length >= FRAME_FLUSH_BATCH) return this.flush();
  }

  flush(): Promise<void> {
    const batch = this.buffer;
    this.buffer = [];
    this.chain = this.chain.then(() => appendFrames(this.sessionId, batch));
    const result = this.chain;
    this.chain = this.chain.catch(() => undefined); // un fallo no envenena los siguientes volcados
    return result;
  }
}

export async function listRecordings(): Promise<RecordingSummary[]> {
  await initConnectionTables();
  const result = await execAsync(
    `SELECT id, started_at, duration_ms, frame_count, header_json FROM ${RECORDING_SESSIONS_TABLE} ORDER BY started_at DESC, id DESC`
  );
  return (result.rows._array as SessionRow[]).map((r) => ({
    id: r.id,
    startedAt: r.started_at,
    durationMs: r.duration_ms,
    frameCount: r.frame_count
  }));
}

/** Reconstruye la traza completa validada con zod. Lanza si no existe o está corrupta. */
export async function loadRecordingTrace(id: number): Promise<SessionTrace> {
  await initConnectionTables();
  const head = await execAsync(`SELECT header_json FROM ${RECORDING_SESSIONS_TABLE} WHERE id = ?`, [id]);
  const row = head.rows._array[0] as { header_json: string } | undefined;
  if (!row) throw new Error(`Recording ${id} not found`);
  const frames = await execAsync(
    `SELECT seq, t_ms AS tMs, dir, hex FROM ${RECORDING_FRAMES_TABLE} WHERE session_id = ? ORDER BY seq`,
    [id]
  );
  return SessionTraceSchema.parse({ header: JSON.parse(row.header_json), frames: frames.rows._array });
}

export async function deleteRecording(id: number): Promise<void> {
  await initConnectionTables();
  await execAsync(`DELETE FROM ${RECORDING_FRAMES_TABLE} WHERE session_id = ?`, [id]);
  await execAsync(`DELETE FROM ${RECORDING_SESSIONS_TABLE} WHERE id = ?`, [id]);
}

/**
 * Deja como máximo `keep` sesiones (las más recientes). Call-site de
 * producción: services/session_pipe_selector.ts:selectPipeFactory, al iniciar
 * una grabación (§36). Se llama con keep = MAX-1 para dejar hueco a la nueva.
 */
export async function purgeOldRecordings(keep: number = MAX_RECORDING_SESSIONS): Promise<number> {
  await initConnectionTables();
  // Sesiones vacías (connect fallido tras crear la fila): no cuentan para la retención.
  const empty = await execAsync(`SELECT id FROM ${RECORDING_SESSIONS_TABLE} WHERE frame_count = 0`);
  const emptyIds = (empty.rows._array as { id: number }[]).map((r) => r.id);
  for (const id of emptyIds) await deleteRecording(id);
  const old = await execAsync(
    `SELECT id FROM ${RECORDING_SESSIONS_TABLE} ORDER BY started_at DESC, id DESC LIMIT -1 OFFSET ?`,
    [Math.max(0, keep)]
  );
  const ids = (old.rows._array as { id: number }[]).map((r) => r.id);
  for (const id of ids) await deleteRecording(id);
  return emptyIds.length + ids.length;
}

async function getFlag(key: string): Promise<boolean> {
  await initConnectionTables();
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [key]);
  return (result.rows._array[0] as { value: string } | undefined)?.value === '1';
}

async function setFlag(key: string, on: boolean): Promise<void> {
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [key, on ? '1' : '0']);
}

export const getRecordingEnabled = (): Promise<boolean> => getFlag(RECORDING_ENABLED_KEY);
export const setRecordingEnabled = (on: boolean): Promise<void> => setFlag(RECORDING_ENABLED_KEY, on);
export const getDemoMode = (): Promise<boolean> => getFlag(DEMO_MODE_KEY);
export const setDemoMode = (on: boolean): Promise<void> => setFlag(DEMO_MODE_KEY, on);
