import { execAsync, initConnectionTables } from '@/db/database';
import { HISTORY_EVENTS_TABLE } from '@/db/schema';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import {
  deserializeDtcReport,
  serializeDtcReport,
  summarizeDtcRead,
  summarizeHealthCheck,
  type HistoryEventKind,
  type HistoryEventSummary,
  type StoredDtcReport
} from '@/lib/history_timeline';
import { guestReason } from '@/services/car_data_guard';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';

/**
 * UI evolution, step 3 — persistence of History events (v2 table `history_events`).
 * Saving never throws: a failure while archiving must not break the check or read that produced it.
 */
export const MAX_HISTORY_EVENTS = 200;

interface EventRow { id: number; kind: HistoryEventKind; created_at: number; summary_json: string; payload_json?: string | null }

async function insertEvent(kind: HistoryEventKind, summary: unknown, payload: unknown, createdAt: number): Promise<number | null> {
  if (guestReason() !== null) return null;
  try {
    await initConnectionTables();
    const res = await execAsync(
      `INSERT INTO ${HISTORY_EVENTS_TABLE} (kind, created_at, summary_json, payload_json) VALUES (?, ?, ?, ?)`,
      [kind, createdAt, JSON.stringify(summary), payload === null ? null : JSON.stringify(payload)]
    );
    // Retention: production call-site of the purge (§36).
    await execAsync(
      `DELETE FROM ${HISTORY_EVENTS_TABLE} WHERE id NOT IN (SELECT id FROM ${HISTORY_EVENTS_TABLE} ORDER BY created_at DESC, id DESC LIMIT ?)`,
      [MAX_HISTORY_EVENTS]
    );
    return (res.insertId as number | undefined) ?? null;
  } catch (e) {
    logWarn('history', 'could not save history event', { kind, ...errorMeta(e) });
    return null;
  }
}

export const saveHealthCheckEvent = (r: HealthCheckResult, at: number = Date.now()): Promise<number | null> =>
  insertEvent('health_check', summarizeHealthCheck(r), r, at);

export const saveDtcReadEvent = (r: DtcReport, at: number = Date.now()): Promise<number | null> =>
  insertEvent('dtc_read', summarizeDtcRead(r), serializeDtcReport(r), at);

/** `sections` = non-null keys of the exported report (the PDF is not stored: only the fact). */
export const saveReportEvent = (sections: string[], at: number = Date.now()): Promise<number | null> =>
  insertEvent('report', { sections }, null, at);

export async function listHistoryEvents(): Promise<HistoryEventSummary[]> {
  await initConnectionTables();
  const res = await execAsync(`SELECT id, kind, created_at, summary_json FROM ${HISTORY_EVENTS_TABLE} ORDER BY created_at DESC, id DESC`);
  return (res.rows._array as EventRow[]).flatMap((r) => {
    try {
      return [{ id: r.id, kind: r.kind, createdAt: r.created_at, summary: JSON.parse(r.summary_json) } as HistoryEventSummary];
    } catch {
      return []; // corrupt row: skipped instead of breaking the list
    }
  });
}

export type HistoryEventDetail =
  | { kind: 'health_check'; createdAt: number; result: HealthCheckResult }
  | { kind: 'dtc_read'; createdAt: number; report: DtcReport }
  | { kind: 'report'; createdAt: number; sections: string[] };

/** Throws if it does not exist. */
export async function loadHistoryEvent(id: number): Promise<HistoryEventDetail> {
  await initConnectionTables();
  const res = await execAsync(`SELECT id, kind, created_at, summary_json, payload_json FROM ${HISTORY_EVENTS_TABLE} WHERE id = ?`, [id]);
  const row = res.rows._array[0] as EventRow | undefined;
  if (!row) throw new Error(`History event ${id} not found`);
  if (row.kind === 'health_check') return { kind: 'health_check', createdAt: row.created_at, result: JSON.parse(row.payload_json ?? 'null') as HealthCheckResult };
  if (row.kind === 'dtc_read') return { kind: 'dtc_read', createdAt: row.created_at, report: deserializeDtcReport(JSON.parse(row.payload_json ?? 'null') as StoredDtcReport) };
  return { kind: 'report', createdAt: row.created_at, sections: (JSON.parse(row.summary_json) as { sections: string[] }).sections };
}

export async function deleteHistoryEvent(id: number): Promise<void> {
  await initConnectionTables();
  await execAsync(`DELETE FROM ${HISTORY_EVENTS_TABLE} WHERE id = ?`, [id]);
}
