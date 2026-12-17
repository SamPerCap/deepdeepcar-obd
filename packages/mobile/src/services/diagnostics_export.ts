import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from '@/lib/trace_anonymizer';
import { anonymizeLogs, anonymizeValue } from '@/lib/log_anonymizer';
import { summarizeTrace, type TraceSummary } from '@/lib/trace_summary';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { getLogContext } from '@/lib/log_context';
import { getLogsAfter, LOG_IO_MAX_ROWS, LOG_IO_TAG, LOG_MAX_ROWS, type StoredLogEntry } from '@/services/log_repository';
import {
  flushActiveTraceSink,
  listRecordings,
  loadRecordingTrace,
  type RecordingSummary
} from '@/services/session_recording_repository';
import { EMPTY_EXPORT_CURSOR, getExportCursor, setExportCursor, type ExportCursor } from '@/services/export_cursor_repository';
import { collectBundleContext, type BundleContext } from '@/services/bundle_context';
import { flushReadingWindow } from '@/services/reading_sampler';
import type { TripFile } from '@/lib/trip_format';
import { sqliteTripStore, type StoredTripSummary } from '@/services/trip_repository';
import { buildTripExport } from '@/services/trip_export';
import { useTripStore } from '@/store/trip_store';
import { APP_VERSION } from '@/services/session_pipe_selector';

/** Format documented field by field in docs/DIAGNOSTICS_BUNDLE.md. */
export const BUNDLE_FORMAT = 'ddc-bundle';
export const BUNDLE_VERSION = 6;
/**
 * SPEC 0064 RF7 / 0080 RF1 — frames carried across all sessions. Measured: a frame serialises to
 * ~70-115 bytes (trace 42: 56,600 frames = 4.0 MB as JSONL), so 100,000 frames stay under ~12 MB.
 * The 44.5-minute drive of 2026-12-16 needed 56,600; 100,000 covers about 75 minutes.
 */
export const MAX_BUNDLE_FRAMES = 100_000;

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
  /** SPEC 0080 RF3: trip ids carried in `trips`, ascending. */
  tripIds: number[];
  /**
   * SPEC 0080 RF1: recordings whose `elm327_io` log rows were left out because their whole trace
   * travels (same tx/rx); their counts stay in `logSummary`.
   */
  ioLogsInTrace: number[];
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
  /** SPEC 0080 RF1: present when only the first `kept` of `total` frames travel. */
  framesTruncated?: { kept: number; total: number };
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
  /** SPEC 0080 RF3: the same `ddc-trip` objects the trip card exports (context null: see `context`). */
  trips: TripFile[];
  logs: StoredLogEntry[];
}

function countBy<T>(items: readonly T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1;
  return out;
}

/**
 * Pure: anonymised trace + its summary + the counts of the logs written during it. `keptFrames`
 * frames travel (0 = none; SPEC 0080 RF1: fewer than the trace has = its first ones). The summary
 * always covers the whole trace.
 */
export function buildSessionEntry(
  input: { recordingId: number; startedAt: number; trace: SessionTrace },
  keptFrames: number,
  logs: readonly StoredLogEntry[]
): SessionEntry {
  const trace = anonymizeTrace(input.trace);
  const own = logs.filter((l) => l.meta?.sessionId === input.recordingId);
  const total = trace.frames.length;
  const kept = Math.max(0, Math.min(keptFrames, total));
  const entry: SessionEntry = {
    recordingId: input.recordingId,
    startedAt: input.startedAt,
    summary: summarizeTrace(trace),
    logSummary: { total: own.length, byLevel: countBy(own, (l) => l.level), byTag: countBy(own, (l) => l.tag) },
    framesIncluded: kept > 0,
    trace: kept === 0 ? null : kept === total ? trace : { ...trace, frames: trace.frames.slice(0, kept) }
  };
  if (kept > 0 && kept < total) entry.framesTruncated = { kept, total };
  return entry;
}

/**
 * Pure (SPEC 0080 RF1): the `elm327_io` rows of a session whose whole trace travels repeat its
 * tx/rx frames, so they are left out of the bundle. Returns the kept logs and those session ids.
 */
export function dropTracedIoLogs(
  logs: readonly StoredLogEntry[],
  sessions: readonly SessionEntry[]
): { logs: StoredLogEntry[]; ioLogsInTrace: number[] } {
  const whole = new Set(sessions.filter((s) => s.framesIncluded && !s.framesTruncated).map((s) => s.recordingId));
  const kept = logs.filter((l) => !(l.tag === LOG_IO_TAG && typeof l.meta?.sessionId === 'number' && whole.has(l.meta.sessionId)));
  return { logs: kept, ioLogsInTrace: [...whole].sort((a, b) => a - b) };
}

/** Pure: assembles the bundle. Logs in chronological (id) order, logs and context anonymised. */
export function buildDiagnosticsBundle(input: {
  logs: readonly StoredLogEntry[];
  sessions: readonly SessionEntry[];
  trips?: readonly TripFile[];
  context: BundleContext | null;
  now?: Date;
  scope?: { mode: ExportMode; sinceLogId: number };
}): DiagnosticsBundle {
  const { sessions, trips = [], context, now = new Date(), scope = { mode: 'all', sinceLogId: 0 } } = input;
  // The cursor still advances over the rows left out, so untilLogId uses every log read.
  const untilLogId = input.logs.reduce<number | null>((max, l) => (max === null || l.id > max ? l.id : max), null);
  const { logs, ioLogsInTrace } = dropTracedIoLogs(input.logs, sessions);
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: now.toISOString().slice(0, 10), // day only: the exact time adds nothing
    appVersion: APP_VERSION,
    scope: {
      ...scope,
      untilLogId,
      recordingIds: sessions.map((s) => s.recordingId),
      tripIds: trips.map((t) => t.tripId),
      ioLogsInTrace
    },
    context: context ? (anonymizeValue(context) as BundleContext) : null,
    sessions: [...sessions],
    trips: [...trips],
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

/**
 * Pure: frames that travel per recording id. SPEC 0080 RF1: the newest recording always travels,
 * cut to its first `budget` frames if larger (it used to be skipped whole, so the longest drive was
 * the one missing); older ones then travel whole while they fit, else only their summary (0).
 */
export function planFrameBudget(
  recordings: ReadonlyArray<Pick<RecordingSummary, 'id' | 'frameCount'>>,
  budget: number = MAX_BUNDLE_FRAMES
): Map<number, number> {
  const plan = new Map<number, number>();
  let left = budget;
  [...recordings]
    .sort((a, b) => b.id - a.id)
    .forEach((r, i) => {
      const kept = i === 0 ? Math.min(r.frameCount, left) : r.frameCount <= left ? r.frameCount : 0;
      plan.set(r.id, kept);
      left -= kept;
    });
  return plan;
}

/** Pure (SPEC 0080 RF3): trips after the cursor, ascending. */
export function selectTripsForExport(trips: readonly StoredTripSummary[], afterTripId: number = 0): number[] {
  return trips
    .map((t) => t.id)
    .filter((id) => id > afterTripId)
    .sort((a, b) => a - b);
}

/**
 * Pure: cursor after an export; never moves backwards (an 'all' export of nothing keeps it).
 * The recording still in progress (`activeRecordingId`) does not advance it, so the next
 * 'new' export carries that session again, complete.
 */
export function nextExportCursor(
  previous: ExportCursor,
  bundle: { scope: Omit<BundleScope, 'tripIds' | 'ioLogsInTrace'> & Partial<Pick<BundleScope, 'tripIds'>> },
  activeRecordingId: number | null = null,
  activeTripId: number | null = null
): ExportCursor {
  const done = bundle.scope.recordingIds.filter((id) => id !== activeRecordingId);
  // SPEC 0080 RF3: a trip still running travels as far as it got and is carried again next time.
  const doneTrips = (bundle.scope.tripIds ?? []).filter((id) => id !== activeTripId);
  return {
    lastLogId: Math.max(previous.lastLogId, bundle.scope.untilLogId ?? 0),
    lastRecordingId: Math.max(previous.lastRecordingId, ...done),
    lastTripId: Math.max(previous.lastTripId ?? 0, ...doneTrips)
  };
}

/** Loads the selected trips one at a time; a broken one is skipped and logged. */
async function loadTrips(ids: readonly number[]): Promise<TripFile[]> {
  const trips: TripFile[] = [];
  for (const id of ids) {
    try {
      trips.push(await buildTripExport(id, sqliteTripStore, null));
    } catch (error) {
      logWarn('diagnostics_export', 'trip unavailable; skipped', { tripId: id, ...errorMeta(error) });
    }
  }
  return trips;
}

/** Id of the trip being logged now, or null. */
function activeTripId(): number | null {
  const status = useTripStore.getState().status;
  return status?.active ? status.tripId : null;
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
      sessions.push(buildSessionEntry({ recordingId: rec.id, startedAt: rec.startedAt, trace }, withFrames.get(rec.id) ?? 0, logs));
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
  await flushActiveTraceSink(); // SPEC 0080 RF5: buffered frames too, before their IO rows are left out
  const cursor = await getExportCursor();
  const base = mode === 'new' ? cursor : EMPTY_EXPORT_CURSOR;
  const logs = await getLogsAfter(base.lastLogId, LOG_MAX_ROWS + LOG_IO_MAX_ROWS);
  let sessions: SessionEntry[] = [];
  try {
    sessions = await loadSessions(selectRecordingsForExport(await listRecordings(), base.lastRecordingId), logs);
  } catch (error) {
    logWarn('diagnostics_export', 'recordings unavailable; exporting logs only', errorMeta(error));
  }
  let trips: TripFile[] = [];
  try {
    trips = await loadTrips(selectTripsForExport(await sqliteTripStore.listTrips(), base.lastTripId ?? 0));
  } catch (error) {
    logWarn('diagnostics_export', 'trips unavailable; exporting without them', errorMeta(error));
  }
  const context = await collectBundleContext();
  const bundle = buildDiagnosticsBundle({ logs, sessions, trips, context, scope: { mode, sinceLogId: base.lastLogId } });
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-bundle-${Date.now()}.json`;
  const json = JSON.stringify(bundle);
  await FileSystem.writeAsStringAsync(uri, json);
  await setExportCursor(nextExportCursor(cursor, bundle, getLogContext().sessionId, activeTripId())).catch((error: unknown) =>
    logWarn('diagnostics_export', 'export cursor not saved', errorMeta(error))
  );
  logInfo('diagnostics_export', 'bundle written', {
    mode,
    bytes: json.length,
    logs: bundle.logs.length,
    sinceLogId: bundle.scope.sinceLogId,
    untilLogId: bundle.scope.untilLogId,
    recordingIds: bundle.scope.recordingIds,
    tripIds: bundle.scope.tripIds,
    framesIncluded: sessions.filter((s) => s.framesIncluded).map((s) => s.recordingId),
    framesTruncated: sessions.filter((s) => s.framesTruncated).map((s) => s.recordingId)
  });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Exportar diagnóstico' });
}
