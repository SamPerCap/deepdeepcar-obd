jest.mock('expo-file-system', () => ({ cacheDirectory: 'file:///cache/' }));
jest.mock('expo-sharing', () => ({}));
jest.mock('@/services/session_pipe_selector', () => ({ APP_VERSION: '0.1.0' }));
jest.mock('@/services/session_recording_repository', () => ({}));
jest.mock('@/services/log_repository', () => ({ LOG_MAX_ROWS: 20000 }));
jest.mock('@/services/export_cursor_repository', () => ({ EMPTY_EXPORT_CURSOR: { lastLogId: 0, lastRecordingId: 0 } }));
jest.mock('@/services/bundle_context', () => ({}));
jest.mock('@/services/reading_sampler', () => ({ flushReadingWindow: jest.fn() }));

import {
  buildDiagnosticsBundle,
  buildSessionEntry,
  nextExportCursor,
  planFrameBudget,
  selectRecordingsForExport,
  MAX_BUNDLE_FRAMES
} from './diagnostics_export';
import type { SessionTrace } from '@/core/value_objects/session_trace';
import type { BundleContext } from '@/services/bundle_context';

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
    const e = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, true, logs);
    const decoded = e.trace!.frames.map((f) => Buffer.from(f.hex, 'hex').toString('ascii')).join('');
    expect(decoded).not.toContain(VIN_HEX);
    expect(e.trace!.header.startedAt).toBeNull();
    expect(e).toMatchObject({ recordingId: 4, startedAt: 1000, framesIncluded: true });
    expect(e.summary.commands['010C']).toMatchObject({ ok: 1 });
    expect(e.logSummary).toEqual({ total: 2, byLevel: { warn: 1, info: 1 }, byTag: { b: 1, a: 1 } });
  });

  it('without frames keeps the summary and drops the trace', () => {
    const e = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, false, []);
    expect(e).toMatchObject({ framesIncluded: false, trace: null });
    expect(e.summary.requests).toBe(2);
  });
});

describe('buildDiagnosticsBundle (SPEC 0064)', () => {
  it('v4: chronological anonymised logs, sessions, anonymised context, scope', () => {
    const session = buildSessionEntry({ recordingId: 4, startedAt: 1000, trace }, true, logs);
    const bundle = buildDiagnosticsBundle({
      logs,
      sessions: [session],
      context,
      now: new Date('2026-11-28T10:11:12Z'),
      scope: { mode: 'new', sinceLogId: 0 }
    });
    const text = JSON.stringify(bundle);
    expect(bundle).toMatchObject({ format: 'ddc-bundle', version: 4, exportedAt: '2026-11-28', appVersion: '0.1.0' });
    expect(bundle.logs.map((l) => l.id)).toEqual([1, 2, 3]);
    expect(bundle.scope).toEqual({ mode: 'new', sinceLogId: 0, untilLogId: 3, recordingIds: [4] });
    expect(text).not.toContain(VIN);
    expect(text).not.toContain('AA:BB:CC');
    expect(text).not.toContain('T10:00');
    expect(bundle.context?.didSweep?.hits).toEqual([{ ecu: '714', did: '2203', hex: '003C8D', length: 3, session: '01' }]);
  });

  it('empty export: no logs, no sessions, null context allowed', () => {
    const b = buildDiagnosticsBundle({ logs: [], sessions: [], context: null });
    expect(b.scope).toEqual({ mode: 'all', sinceLogId: 0, untilLogId: null, recordingIds: [] });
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
  it('includes frames newest-first while they fit; older ones keep only the summary', () => {
    const recs = [
      { id: 1, frameCount: 30 },
      { id: 2, frameCount: 50 },
      { id: 3, frameCount: 40 }
    ];
    expect([...planFrameBudget(recs, 100)].sort()).toEqual([2, 3]);
    expect([...planFrameBudget(recs, 1000)].sort()).toEqual([1, 2, 3]);
    expect(planFrameBudget(recs, 10).size).toBe(0);
  });

  it('measured size: MAX_BUNDLE_FRAMES serialise under 6 MB', () => {
    const frame = { seq: 123456, tMs: 3_599_999, dir: 'rx', hex: hex('7E8 10 14 62 F1 90 58 58\r\r>') };
    const bytes = JSON.stringify(frame).length * MAX_BUNDLE_FRAMES;
    expect(bytes).toBeLessThan(6 * 1024 * 1024);
  });
});

describe('nextExportCursor', () => {
  it('advances to the last log and the highest recording exported', () => {
    expect(
      nextExportCursor(
        { lastLogId: 6050, lastRecordingId: 3 },
        { scope: { mode: 'new', sinceLogId: 6050, untilLogId: 6059, recordingIds: [4, 5] } }
      )
    ).toEqual({ lastLogId: 6059, lastRecordingId: 5 });
  });

  it('the recording in progress does not advance it (next export carries it complete)', () => {
    expect(
      nextExportCursor(
        { lastLogId: 0, lastRecordingId: 3 },
        { scope: { mode: 'new', sinceLogId: 0, untilLogId: 9, recordingIds: [4, 5] } },
        5
      )
    ).toEqual({ lastLogId: 9, lastRecordingId: 4 });
  });

  it('never moves backwards on an empty export', () => {
    expect(
      nextExportCursor(
        { lastLogId: 6059, lastRecordingId: 5 },
        { scope: { mode: 'all', sinceLogId: 0, untilLogId: null, recordingIds: [] } }
      )
    ).toEqual({ lastLogId: 6059, lastRecordingId: 5 });
  });
});
