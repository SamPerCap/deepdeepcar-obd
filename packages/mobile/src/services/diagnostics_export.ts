import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from '@/lib/trace_anonymizer';
import { anonymizeLogs, anonymizeValue } from '@/lib/log_anonymizer';
import { summarizeTrace, type TraceSummary } from '@/lib/trace_summary';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { getLogContext } from '@/lib/log_context';
import { getLogsAfter, LOG_MAX_ROWS, type StoredLogEntry } from '@/services/log_repository';
import {
  listRecordings,
  loadRecordingTrace,
  type RecordingSummary
} from '@/services/session_recording_repository';
import { EMPTY_EXPORT_CURSOR, getExportCursor, setExportCursor, type ExportCursor } from '@/services/export_cursor_repository';
import { collectBundleContext, type BundleContext } from '@/services/bundle_context';
import { flushReadingWindow } from '@/services/reading_sampler';
import { APP_VERSION } from '@/services/session_pipe_selector';

/** Format documented field by field in docs/DIAGNOSTICS_BUNDLE.md. */
export const BUNDLE_FORMAT = 'ddc-bundle';
export const BUNDLE_VERSION = 4;
/**
 * SPEC 0064 RF7 — frames carried across all sessions. Measured: a frame
 * serialises to ~60-110 bytes, so 50,000 frames stay under ~5 MB.
 */
export const MAX_BUNDLE_FRAMES = 50_000;

/** 'new': only what the previous export did not carry; 'all': everything retained. */
export type ExportMode = 'new' | 'all';

/** Which slice of the device data this bundle holds. */
export interface BundleScope {
  mode: ExportMode;
  /** Logs strictly after this id (0 = from the oldest retained). */
  sinceLogId: number;
  /** Highest log id included (null when there are no logs). */
  untilLogId: number | null;
  /** Recording ids carried in `sessions`, chronological. */
  recordingIds: number[];
}

export interface LogSummary {
  total: number;
  byLevel: Record<string, number>;
  byTag: Record<string, number>;
}

/** One recorded connection session (SPEC 0064 RF1-RF3). */
export interface SessionEntry {
  /** = `meta.sessionId` of the logs written during this session. */
  recordingId: number;
  /** Epoch ms of the recording start (same clock as log timestamps). */
  startedAt: number;
  summary: TraceSummary;
  logSummary: LogSummary;
  /** false when the frame budget left this session out: only its summary travels. */
  framesIncluded: boolean;
  trace: SessionTrace | null;
}

export interface DiagnosticsBundle {
  format: typeof BUNDLE_FORMAT;
  version: typeof BUNDLE_VERSION;
  exportedAt: string;
  appVersion: string;
  scope: BundleScope;
  context: BundleContext | null;
  sessions: SessionEntry[];
  logs: StoredLogEntry[];
}

function countBy<T>(items: readonly T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
}

/** Pure: anonymised trace + its summary + the counts of the logs written during it. */
export function buildSessionEntry(
  input: { recordingId: number; startedAt: number; trace: SessionTrace },
  includeFrames: boolean,
  logs: readonly StoredLogEntry[]
): SessionEntry {
  const trace = anonymizeTrace(input.trace);
  const own = logs.filter((l) => l.meta?.sessionId === input.recordingId);
  return {
    recordingId: input.recordingId,
    startedAt: input.startedAt,
    summary: summarizeTrace(trace),
    logSummary: { total: own.length, byLevel: countBy(own, (l) => l.level), byTag: countBy(own, (l) => l.tag) },
    framesIncluded: includeFrames,
    trace: includeFrames ? trace : null
  };
}

/** Pure: assembles the bundle. Logs in chronological (id) order, logs and context anonymised. */
export function buildDiagnosticsBundle(input: {
  logs: readonly StoredLogEntry[];
  sessions: readonly SessionEntry[];
  context: BundleContext | null;
  now?: Date;
  scope?: { mode: ExportMode; sinceLogId: number };
}): DiagnosticsBundle {
  const { logs, sessions, context, now = new Date(), scope = { mode: 'all', sinceLogId: 0 } } = input;
  const untilLogId = logs.reduce<number | null>((max, l) => (max === null || l.id > max ? l.id : max), null);
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: now.toISOString().slice(0, 10), // day only: the exact time adds nothing
    appVersion: APP_VERSION,
    scope: { ...scope, untilLogId, recordingIds: sessions.map((s) => s.recordingId) },
    context: context ? (anonymizeValue(context) as BundleContext) : null,
    sessions: [...sessions],
    logs: anonymizeLogs([...logs].sort((a, b) => a.id - b.id))
  };
}

/** Pure: every recording with frames after the cursor (a failed connect leaves an empty row), oldest first. */
export function selectRecordingsForExport(
  recordings: readonly RecordingSummary[],
  afterRecordingId: number = 0
): RecordingSummary[] {
  return recordings
    .filter((r) => r.frameCount > 0 && r.id > afterRecordingId)
    .sort((a, b) => a.startedAt - b.startedAt || a.id - b.id);
}

/** Pure: ids whose frames travel, newest first while they fit in `budget`; the rest keep only their summary. */
export function planFrameBudget(
  recordings: ReadonlyArray<Pick<RecordingSummary, 'id' | 'frameCount'>>,
  budget: number = MAX_BUNDLE_FRAMES
): Set<number> {
  const included = new Set<number>();
  let left = budget;
  for (const r of [...recordings].sort((a, b) => b.id - a.id)) {
    if (r.frameCount <= left) {
      included.add(r.id);
      left -= r.frameCount;
    }
  }
  return included;
}

/**
 * Pure: cursor after an export; never moves backwards (an 'all' export of nothing keeps it).
 * The recording still in progress (`activeRecordingId`) does not advance it, so the next
 * 'new' export carries that session again, complete.
 */
export function nextExportCursor(
  previous: ExportCursor,
  bundle: Pick<DiagnosticsBundle, 'scope'>,
  activeRecordingId: number | null = null
): ExportCursor {
  const done = bundle.scope.recordingIds.filter((id) => id !== activeRecordingId);
  return {
    lastLogId: Math.max(previous.lastLogId, bundle.scope.untilLogId ?? 0),
    lastRecordingId: Math.max(previous.lastRecordingId, ...done)
  };
}

/** Loads the selected recordings one at a time (peak memory = one trace). A broken one is skipped and logged. */
async function loadSessions(
  selected: readonly RecordingSummary[],
  logs: readonly StoredLogEntry[]
): Promise<SessionEntry[]> {
  const withFrames = planFrameBudget(selected);
  const sessions: SessionEntry[] = [];
  for (const rec of selected) {
    try {
      const trace = await loadRecordingTrace(rec.id);
      sessions.push(buildSessionEntry({ recordingId: rec.id, startedAt: rec.startedAt, trace }, withFrames.has(rec.id), logs));
    } catch (error) {
      logWarn('diagnostics_export', 'recording unavailable; skipped', { recordingId: rec.id, ...errorMeta(error) });
    }
  }
  return sessions;
}

const EXPORT_DIR = `${FileSystem.cacheDirectory}diagnostics/`;

/**
 * Exports logs + every recording + context and opens the share sheet.
 * 'new' (default) carries only what the previous export did not; 'all' carries
 * everything retained. Either way the cursor advances once the file is written.
 */
export async function exportDiagnosticsBundle(mode: ExportMode = 'new'): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  flushReadingWindow(); // the minute in progress goes into this bundle
  const cursor = await getExportCursor();
  const base = mode === 'new' ? cursor : EMPTY_EXPORT_CURSOR;
  const logs = await getLogsAfter(base.lastLogId, LOG_MAX_ROWS);
  let sessions: SessionEntry[] = [];
  try {
    sessions = await loadSessions(selectRecordingsForExport(await listRecordings(), base.lastRecordingId), logs);
  } catch (error) {
    logWarn('diagnostics_export', 'recordings unavailable; exporting logs only', errorMeta(error));
  }
  const context = await collectBundleContext();
  const bundle = buildDiagnosticsBundle({ logs, sessions, context, scope: { mode, sinceLogId: base.lastLogId } });
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-bundle-${Date.now()}.json`;
  const json = JSON.stringify(bundle);
  await FileSystem.writeAsStringAsync(uri, json);
  await setExportCursor(nextExportCursor(cursor, bundle, getLogContext().sessionId)).catch((error: unknown) =>
    logWarn('diagnostics_export', 'export cursor not saved', errorMeta(error))
  );
  logInfo('diagnostics_export', 'bundle written', {
    mode,
    bytes: json.length,
    logs: bundle.logs.length,
    sinceLogId: bundle.scope.sinceLogId,
    untilLogId: bundle.scope.untilLogId,
    recordingIds: bundle.scope.recordingIds,
    framesIncluded: sessions.filter((s) => s.framesIncluded).map((s) => s.recordingId)
  });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Exportar diagnóstico' });
}
