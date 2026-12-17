import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';

const CURSOR_KEY = 'diagnostics_export_cursor';

/** What the last diagnostics export already contained, so the next one only carries what is new. */
export interface ExportCursor {
  lastLogId: number;
  lastRecordingId: number;
  /** SPEC 0080 RF3: highest trip carried (absent in cursors saved before v6 = 0). */
  lastTripId?: number;
}

export const EMPTY_EXPORT_CURSOR: ExportCursor = { lastLogId: 0, lastRecordingId: 0, lastTripId: 0 };

/** Resilient: a missing or corrupt value reads as "nothing exported yet". */
export async function getExportCursor(): Promise<ExportCursor> {
  try {
    await initConnectionTables();
    const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [CURSOR_KEY]);
    const raw = (result.rows._array[0] as { value: string } | undefined)?.value;
    if (!raw) return EMPTY_EXPORT_CURSOR;
    const parsed = JSON.parse(raw) as Partial<ExportCursor>;
    return {
      lastLogId: Number.isFinite(parsed.lastLogId) ? Number(parsed.lastLogId) : 0,
      lastRecordingId: Number.isFinite(parsed.lastRecordingId) ? Number(parsed.lastRecordingId) : 0,
      lastTripId: Number.isFinite(parsed.lastTripId) ? Number(parsed.lastTripId) : 0
    };
  } catch {
    return EMPTY_EXPORT_CURSOR;
  }
}

export async function setExportCursor(cursor: ExportCursor): Promise<void> {
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [
    CURSOR_KEY,
    JSON.stringify(cursor)
  ]);
}
