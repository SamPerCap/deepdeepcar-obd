import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from '@/lib/trace_anonymizer';
import { anonymizeLogs } from '@/lib/log_anonymizer';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { getRecentLogs, LOG_MAX_ROWS, type StoredLogEntry } from '@/services/log_repository';
import { listRecordings, loadRecordingTrace } from '@/services/session_recording_repository';
import { APP_VERSION } from '@/services/session_pipe_selector';

export const BUNDLE_FORMAT = 'ddc-bundle';
export const BUNDLE_VERSION = 1;

export interface DiagnosticsBundle {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  exportedAt: string;
  appVersion: string;
  logs: StoredLogEntry[];
  trace: { recordingId: number; trace: SessionTrace } | null;
}

/** SPEC 0054 RF8 — pure: logs + trace, both anonymised. Logs in chronological order. */
export function buildDiagnosticsBundle(
  logs: readonly StoredLogEntry[],
  trace: { recordingId: number; trace: SessionTrace } | null,
  now: Date = new Date()
): DiagnosticsBundle {
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: now.toISOString().slice(0, 10), // day only: the exact time adds nothing and locates
    appVersion: APP_VERSION,
    logs: anonymizeLogs([...logs].reverse()),
    trace: trace ? { recordingId: trace.recordingId, trace: anonymizeTrace(trace.trace) } : null
  };
}

const EXPORT_DIR = `${FileSystem.cacheDirectory}diagnostics/`;

/** Exports all retained logs + the last recording (if any) and opens the share sheet. */
export async function exportDiagnosticsBundle(): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  const logs = await getRecentLogs(LOG_MAX_ROWS);
  let trace: DiagnosticsBundle['trace'] = null;
  try {
    const [latest] = await listRecordings();
    if (latest) trace = { recordingId: latest.id, trace: await loadRecordingTrace(latest.id) };
  } catch (error) {
    logWarn('diagnostics_export', 'latest recording unavailable; exporting logs only', errorMeta(error));
  }
  const bundle = buildDiagnosticsBundle(logs, trace);
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-bundle-${Date.now()}.json`;
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(bundle));
  logInfo('diagnostics_export', 'bundle written', { logs: bundle.logs.length, recordingId: trace?.recordingId ?? null });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Exportar diagnóstico' });
}
