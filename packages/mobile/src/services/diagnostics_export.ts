import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from '@/lib/trace_anonymizer';
import { anonymizeLogs } from '@/lib/log_anonymizer';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { getLogsAfter, LOG_MAX_ROWS, type StoredLogEntry } from '@/services/log_repository';
import {
  listRecordings,
  loadRecordingTrace,
  type RecordingSummary
} from '@/services/session_recording_repository';
import { EMPTY_EXPORT_CURSOR, getExportCursor, setExportCursor, type ExportCursor } from '@/services/export_cursor_repository';
import { APP_VERSION } from '@/services/session_pipe_selector';

export const BUNDLE_FORMAT = 'ddc-bundle';
export const BUNDLE_VERSION = 2;

/** 'new': only what the previous export did not carry; 'all': everything retained. */
export type ExportMode = 'new' | 'all';

/** Tells the reader which slice of the device log this bundle holds (v2). */
export interface BundleScope {
  mode: ExportMode;
  /** Logs strictly after this id (0 = from the oldest retained). */
  sinceLogId: number;
  /** Highest log id included (null when there are no logs). */
  untilLogId: number | null;
}

export interface DiagnosticsBundle {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  exportedAt: string;
  appVersion: string;
  scope: BundleScope;
  logs: StoredLogEntry[];
  trace: { recordingId: number; trace: SessionTrace } | null;
}

/** SPEC 0054 RF8 — pure: logs + trace, both anonymised. Logs in chronological order. */
export function buildDiagnosticsBundle(
  logs: readonly StoredLogEntry[],
  trace: { recordingId: number; trace: SessionTrace } | null,
  now: Date = new Date(),
  scope: { mode: ExportMode; sinceLogId: number } = { mode: 'all', sinceLogId: 0 }
): DiagnosticsBundle {
  const untilLogId = logs.reduce<number | null>((max, l) => (max === null || l.id > max ? l.id : max), null);
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: now.toISOString().slice(0, 10), // day only: the exact time adds nothing and locates
    appVersion: APP_VERSION,
    scope: { ...scope, untilLogId },
    logs: anonymizeLogs([...logs].reverse()),
    trace: trace ? { recordingId: trace.recordingId, trace: anonymizeTrace(trace.trace) } : null
  };
}

/**
 * Pure: the most recent recording that actually holds frames (a failed connect
 * leaves an empty row on top) and, in 'new' mode, was not exported before.
 */
export function pickTraceRecording(
  recordings: readonly RecordingSummary[],
  afterRecordingId: number = 0
): RecordingSummary | null {
  return recordings.find((r) => r.frameCount > 0 && r.id > afterRecordingId) ?? null;
}

/** Pure: cursor after an export; never moves backwards (an 'all' export of nothing keeps it). */
export function nextExportCursor(
  previous: ExportCursor,
  bundle: Pick<DiagnosticsBundle, 'scope' | 'trace'>
): ExportCursor {
  return {
    lastLogId: Math.max(previous.lastLogId, bundle.scope.untilLogId ?? 0),
    lastRecordingId: Math.max(previous.lastRecordingId, bundle.trace?.recordingId ?? 0)
  };
}

const EXPORT_DIR = `${FileSystem.cacheDirectory}diagnostics/`;

/**
 * Exports logs + the latest non-empty recording and opens the share sheet.
 * 'new' (default) carries only what the previous export did not; 'all' carries
 * everything retained. Either way the cursor advances once the file is written.
 */
export async function exportDiagnosticsBundle(mode: ExportMode = 'new'): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  const cursor = await getExportCursor();
  const base = mode === 'new' ? cursor : EMPTY_EXPORT_CURSOR;
  const logs = await getLogsAfter(base.lastLogId, LOG_MAX_ROWS);
  let trace: DiagnosticsBundle['trace'] = null;
  try {
    const picked = pickTraceRecording(await listRecordings(), base.lastRecordingId);
    if (picked) trace = { recordingId: picked.id, trace: await loadRecordingTrace(picked.id) };
  } catch (error) {
    logWarn('diagnostics_export', 'latest recording unavailable; exporting logs only', errorMeta(error));
  }
  const bundle = buildDiagnosticsBundle(logs, trace, new Date(), { mode, sinceLogId: base.lastLogId });
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-bundle-${Date.now()}.json`;
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(bundle));
  await setExportCursor(nextExportCursor(cursor, bundle)).catch((error: unknown) =>
    logWarn('diagnostics_export', 'export cursor not saved', errorMeta(error))
  );
  logInfo('diagnostics_export', 'bundle written', {
    mode,
    logs: bundle.logs.length,
    sinceLogId: bundle.scope.sinceLogId,
    untilLogId: bundle.scope.untilLogId,
    recordingId: trace?.recordingId ?? null
  });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Exportar diagnóstico' });
}
