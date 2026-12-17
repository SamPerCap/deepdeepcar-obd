jest.mock('expo-file-system', () => ({ cacheDirectory: 'file:///cache/' }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/services/session_pipe_selector', () => ({ APP_VERSION: '0.1.0' }));
jest.mock('@/services/session_recording_repository', () => ({}));
jest.mock('@/services/log_repository', () => ({ LOG_MAX_ROWS: 20000, LOG_IO_MAX_ROWS: 40000, LOG_IO_TAG: 'elm327_io' }));
jest.mock('@/services/trip_repository', () => ({ sqliteTripStore: {} }));
jest.mock('@/services/trip_export', () => ({}));
jest.mock('@/store/trip_store', () => ({ useTripStore: { getState: () => ({ status: null }) } }));
jest.mock('@/services/export_cursor_repository', () => ({ EMPTY_EXPORT_CURSOR: { lastLogId: 0, lastRecordingId: 0 } }));
jest.mock('@/services/bundle_context', () => ({}));
jest.mock('@/services/reading_sampler', () => ({ flushReadingWindow: jest.fn() }));

import {
  buildDiagnosticsBundle,
  buildSessionEntry,
  dropTracedIoLogs,
  nextExportCursor,
  planFrameBudget,
  selectRecordingsForExport,
  selectTripsForExport,
  MAX_BUNDLE_FRAMES
} from './diagnostics_export';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import type { BundleContext } from '@/services/bundle_context';
import type { TripFile } from '@/lib/trip_format';

const VIN = 'VSSZZZ6JZ9R123456';
const VIN_HEX = Buffer.from(VIN, 'ascii').toString('hex').toUpperCase();
const hex = (s: string): string => Buffer.from(s, 'ascii').toString('hex');

const trace: SessionTrace = {
  header: {
    format: 'ddc-trace',
    version: 1,
    startedAt: '2026-11-28T10:00:00.000Z',
    appVersion: '0.1.0',
    adapter: { address: 'AA:BB:CC:11:22:33' },
    note: ''
  },
  frames: [
    { seq: 0, tMs: 0, dir: 'tx', hex: hex('22F190\r') },
    { seq: 1, tMs: 9, dir: 'rx', hex: hex(`62F190${VIN_HEX}\r\r>`) },
    { seq: 2, tMs: 20, dir: 'tx', hex: hex('010C\r') },
    { seq: 3, tMs: 50, dir: 'rx', hex: hex('7E8 04 41 0C 0B B8\r\r>') }
  ]
};

const context: BundleContext = {
  device: { os: 'android', osVersion: 33, manufacturer: 'X', model: 'Y', androidRelease: '13' },
  settings: { recordingEnabled: true, demoMode: false, copilot: false },
  pinnedWidgets: [`note ${VIN}`],
  catalog: { obdStandard: 1, obdb: 2, vag: 3 },
  discovery: [{ vehicleId: VIN, ecu: '7E0', lastSeenAt: 1, counts: {}, supported: [], rejected: [] }],
  didSweep: {
    runs: [{ ecu: '714', start: 0x2200, end: 0x22ff, doneUntil: 0x22ff, startedAt: 1, updatedAt: 2 }],
    chunks: [{ ecu: '714', start: 0x2200, end: 0x22ff, n: 256, positive: 1, nrcCounts: { '31': 255 }, noResponse: 0, errors: 0, durationMs: 30000, at: 2 }],
    hits: [{ ecu: '714', did: '2203', hex: '003C8D', length: 3, session: '01' }]
  }
};

const logs = [
  { id: 2, level: 'warn' as const, tag: 'b', message: `vin ${VIN} mac AA:BB:CC:11:22:33`, timestamp: 2, meta: { sessionId: 4 } },
  { id: 1, level: 'info' as const, tag: 'a', message: 'first', timestamp: 1, meta: { sessionId: 4 } },
  { id: 3, level: 'info' as const, tag: 'a', message: 'other session', timestamp: 3, meta: { sessionId: 9 } }
];

describe('buildSessionEntry (SPEC 0064 RF1-RF3)', () => {
  it('anonymises the trace, summarises it and counts the session logs', () => {
    const e = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, trace.frames.length, logs);
    const decoded = e.trace!.frames.map((f) => Buffer.from(f.hex, 'hex').toString('ascii')).join('');
    expect(decoded).not.toContain(VIN_HEX);
    expect(e.trace!.header.startedAt).toBeNull();
    expect(e).toMatchObject({ recordingId: 4, startedAt: 1000, framesIncluded: true });
    expect(e.framesTruncated).toBeUndefined();
    expect(e.summary.commands['010C']).toMatchObject({ ok: 1 });
    expect(e.logSummary).toEqual({ total: 2, byLevel: { warn: 1, info: 1 }, byTag: { b: 1, a: 1 } });
  });

  it('without frames keeps the summary and drops the trace', () => {
    const e = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, 0, []);
    expect(e).toMatchObject({ framesIncluded: false, trace: null });
    expect(e.summary.requests).toBe(2);
  });

  it('SPEC 0080 RF1: a truncated entry keeps its first frames and summarises the whole trace', () => {
    const e = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, 2, []);
    expect(e.framesIncluded).toBe(true);
    expect(e.framesTruncated).toEqual({ kept: 2, total: trace.frames.length });
    expect(e.trace!.frames.map((f) => f.seq)).toEqual([0, 1]);
    expect(e.summary).toMatchObject({ frames: trace.frames.length, requests: 2 });
  });
});

describe('buildDiagnosticsBundle (SPEC 0064)', () => {
  it('v4: chronological anonymised logs, sessions, anonymised context, scope', () => {
    const session = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, trace.frames.length, logs);
    const bundle = buildDiagnosticsBundle({
      logs,
      sessions: [session],
      context,
      now: new Date('2026-11-28T10:11:12Z'),
      scope: { mode: 'new', sinceLogId: 0 }
    });
    const text = JSON.stringify(bundle);
    expect(bundle).toMatchObject({ format: 'ddc-bundle', version: 6, exportedAt: '2026-11-28', appVersion: '0.1.0' });
    expect(bundle.logs.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(bundle.scope).toEqual({ mode: 'new', sinceLogId: 0, untilLogId: 3, recordingIds: [4], tripIds: [], ioLogsInTrace: [4] });
    expect(bundle.trips).toEqual([]);
    expect(text).not.toContain(VIN);
    expect(text).not.toContain('AA:BB:CC');
    expect(text).not.toContain('T10:00');
    expect(bundle.context?.didSweep?.hits).toEqual([{ ecu: '714', did: '2203', hex: '003C8D', length: 3, session: '01' }]);
  });

  it('empty export: no logs, no sessions, null context allowed', () => {
    const b = buildDiagnosticsBundle({ logs: [], sessions: [], context: null });
    expect(b.scope).toEqual({ mode: 'all', sinceLogId: 0, untilLogId: null, recordingIds: [], tripIds: [], ioLogsInTrace: [] });
    expect(b.sessions).toEqual([]);
    expect(b.context).toBeNull();
  });
});

describe('selectRecordingsForExport (RF1)', () => {
  // Newest first, as listRecordings returns them. 11 and 10 are failed reconnects (no frames).
  const recordings = [
    { id: 11, startedAt: 400, durationMs: 0, frameCount: 0 },
    { id: 10, startedAt: 300, durationMs: 0, frameCount: 0 },
    { id: 5, startedAt: 200, durationMs: 9000, frameCount: 1500 },
    { id: 3, startedAt: 100, durationMs: 8000, frameCount: 2900 }
  ];

  it('every non-empty recording after the cursor, oldest first', () => {
    expect(selectRecordingsForExport(recordings).map((r) => r.id)).toEqual([3, 5]);
    expect(selectRecordingsForExport(recordings, 3).map((r) => r.id)).toEqual([5]);
    expect(selectRecordingsForExport(recordings, 5)).toEqual([]);
  });
});

describe('planFrameBudget (RF1/RF7)', () => {
  const recs = [
    { id: 1, frameCount: 30 },
    { id: 2, frameCount: 50 },
    { id: 3, frameCount: 40 }
  ];
  const plan = (budget: number): Array<[number, number]> => [...planFrameBudget(recs, budget)].sort((a, b) => a[0] - b[0]);

  it('everything fits: every recording whole', () => {
    expect(plan(1000)).toEqual([[1, 30], [2, 50], [3, 40]]);
  });

  it('older recordings travel whole while they fit, newest first; the rest keep only the summary', () => {
    expect(plan(100)).toEqual([[1, 0], [2, 50], [3, 40]]);
  });

  it('SPEC 0080 RF1: the newest recording always travels, cut to the budget; older ones get nothing', () => {
    expect(plan(10)).toEqual([[1, 0], [2, 0], [3, 10]]);
    // Bundle 2026-12-17: recording 42 (56,600 frames) was skipped while 37 and 40 travelled.
    const real = [
      { id: 37, frameCount: 10_950 },
      { id: 40, frameCount: 28_700 },
      { id: 42, frameCount: 56_600 }
    ];
    const old = planFrameBudget(real, 50_000);
    expect(old.get(42)).toBe(50_000);
    expect(old.get(40)).toBe(0);
    expect(old.get(37)).toBe(0);
    const now = planFrameBudget(real, MAX_BUNDLE_FRAMES);
    expect(now.get(42)).toBe(56_600);
    expect(now.get(40)).toBe(28_700);
    expect(now.get(37)).toBe(MAX_BUNDLE_FRAMES - 56_600 - 28_700 >= 10_950 ? 10_950 : 0);
  });

  it('never exceeds the budget', () => {
    for (const budget of [0, 1, 39, 40, 41, 89, 90, 119, 120, 500]) {
      const total = [...planFrameBudget(recs, budget).values()].reduce((a, b) => a + b, 0);
      expect(total).toBeLessThanOrEqual(budget);
    }
  });

  it('measured size: MAX_BUNDLE_FRAMES serialise under 12 MB', () => {
    const frame = { seq: 123456, tMs: 3_599_999, dir: 'rx', hex: hex('7E8 10 14 62 F1 90 58 58\r\r>') };
    const bytes = JSON.stringify(frame).length * MAX_BUNDLE_FRAMES;
    expect(bytes).toBeLessThan(12 * 1024 * 1024);
  });
});

describe('dropTracedIoLogs (SPEC 0080 RF1)', () => {
  const io = (id: number, sessionId: number) => ({ id, level: 'debug' as const, tag: 'elm327_io', message: 'io', timestamp: id, meta: { sessionId } });
  const other = { id: 9, level: 'info' as const, tag: 'trip_logger', message: 'x', timestamp: 9, meta: { sessionId: 4 } };
  const whole = buildSessionEntry({ recordingId: 4, startedAt: 0, trace }, trace.frames.length, []);
  const cut = buildSessionEntry({ recordingId: 5, startedAt: 0, trace }, 1, []);
  const none = buildSessionEntry({ recordingId: 6, startedAt: 0, trace }, 0, []);

  it('drops only the IO rows of sessions whose whole trace travels', () => {
    const r = dropTracedIoLogs([io(1, 4), io(2, 5), io(3, 6), io(4, 7), other], [whole, cut, none]);
    expect(r.logs.map((l) => l.id)).toEqual([2, 3, 4, 9]);
    expect(r.ioLogsInTrace).toEqual([4]);
  });

  it('the bundle cursor still covers the dropped rows', () => {
    const b = buildDiagnosticsBundle({ logs: [io(1, 4), io(12, 4)], sessions: [whole], context: null });
    expect(b.logs).toEqual([]);
    expect(b.scope.untilLogId).toBe(12);
  });
});

describe('trips in the bundle (SPEC 0080 RF3)', () => {
  const trip = (tripId: number) => ({ format: 'ddc-trip', version: 1, tripId }) as unknown as TripFile;

  it('selectTripsForExport: ids after the cursor, ascending', () => {
    const stored = [5, 3, 8].map((id) => ({ id, startedAt: id, endedAt: null, endReason: null, bytes: 0, samples: 0 }));
    expect(selectTripsForExport(stored)).toEqual([3, 5, 8]);
    expect(selectTripsForExport(stored, 5)).toEqual([8]);
    expect(selectTripsForExport(stored, 8)).toEqual([]);
  });

  it('the bundle carries the trips and their ids', () => {
    const b = buildDiagnosticsBundle({ logs: [], sessions: [], trips: [trip(3), trip(5)], context: null });
    expect(b.trips.map((t) => t.tripId)).toEqual([3, 5]);
    expect(b.scope.tripIds).toEqual([3, 5]);
  });

  it('the cursor advances over finished trips, not over the one still running', () => {
    const scope = { mode: 'new' as const, sinceLogId: 0, untilLogId: null, recordingIds: [], tripIds: [3, 5] };
    expect(nextExportCursor({ lastLogId: 0, lastRecordingId: 0 }, { scope })).toEqual({ lastLogId: 0, lastRecordingId: 0, lastTripId: 5 });
    expect(nextExportCursor({ lastLogId: 0, lastRecordingId: 0 }, { scope }, null, 5)).toEqual({ lastLogId: 0, lastRecordingId: 0, lastTripId: 3 });
    expect(nextExportCursor({ lastLogId: 0, lastRecordingId: 0, lastTripId: 9 }, { scope })).toMatchObject({ lastTripId: 9 });
  });
});

describe('nextExportCursor', () => {
  it('advances to the last log and the highest recording exported', () => {
    expect(
      nextExportCursor(
        { lastLogId: 6050, lastRecordingId: 3 },
        { scope: { mode: 'new', sinceLogId: 6050, untilLogId: 6059, recordingIds: [4, 5] } }
      )
    ).toEqual({ lastLogId: 6059, lastRecordingId: 5, lastTripId: 0 });
  });

  it('the recording in progress does not advance it (next export carries it complete)', () => {
    expect(
      nextExportCursor(
        { lastLogId: 0, lastRecordingId: 3 },
        { scope: { mode: 'new', sinceLogId: 0, untilLogId: 9, recordingIds: [4, 5] } },
        5
      )
    ).toEqual({ lastLogId: 9, lastRecordingId: 4, lastTripId: 0 });
  });

  it('never moves backwards on an empty export', () => {
    expect(
      nextExportCursor(
        { lastLogId: 6059, lastRecordingId: 5 },
        { scope: { mode: 'all', sinceLogId: 0, untilLogId: null, recordingIds: [] } }
      )
    ).toEqual({ lastLogId: 6059, lastRecordingId: 5, lastTripId: 0 });
  });
});
