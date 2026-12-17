/**
 * export_cursor_repository.ts: the diagnostics export cursor in app_meta.
 * Same DDL-auto-succeeds expo-sqlite mock as log_repository.test.ts.
 */
interface FakeResult {
  rows: { _array: unknown[]; length: number };
  rowsAffected: number;
}

const DEFAULT_RESULT: FakeResult = { rows: { _array: [], length: 0 }, rowsAffected: 0 };
const mockExecCalls: { sql: string; params: unknown[] }[] = [];
const mockResultQueue: FakeResult[] = [];
let mockFailNext = false;

function queueResult(r: Partial<FakeResult>): void {
  mockResultQueue.push({ ...DEFAULT_RESULT, ...r });
}

function mockIsDdl(sql: string): boolean {
  return /^\s*(CREATE (TABLE|INDEX)|PRAGMA)/i.test(sql);
}

jest.mock('expo-sqlite', () => ({
  openDatabase: () => ({
    transaction: (cb: (tx: unknown) => void) => {
      const tx = {
        executeSql: (
          sql: string,
          params: unknown[] = [],
          success?: (tx: unknown, result: FakeResult) => void,
          error?: (tx: unknown, err: Error) => boolean
        ) => {
          mockExecCalls.push({ sql, params });
          if (mockFailNext && error) {
            error(tx, new Error('mock sql failure'));
            return;
          }
          if (mockIsDdl(sql)) {
            success?.(tx, DEFAULT_RESULT);
            return;
          }
          success?.(tx, mockResultQueue.shift() ?? DEFAULT_RESULT);
        }
      };
      cb(tx);
    }
  })
}));

import { getExportCursor, setExportCursor, EMPTY_EXPORT_CURSOR } from './export_cursor_repository';

beforeEach(() => {
  mockExecCalls.length = 0;
  mockResultQueue.length = 0;
  mockFailNext = false;
});

describe('export cursor', () => {
  it('reads nothing as the empty cursor', async () => {
    queueResult({ rows: { _array: [], length: 0 } });
    await expect(getExportCursor()).resolves.toEqual(EMPTY_EXPORT_CURSOR);
  });

  it('round-trips through app_meta as JSON', async () => {
    await setExportCursor({ lastLogId: 6059, lastRecordingId: 5 });
    const write = mockExecCalls.find((c) => c.sql.includes('INSERT OR REPLACE INTO app_meta'));
    expect(write?.params).toEqual(['diagnostics_export_cursor', '{"lastLogId":6059,"lastRecordingId":5}']);

    queueResult({ rows: { _array: [{ value: write?.params[1] }], length: 1 } });
    // SPEC 0080 RF3: a cursor saved before v6 has no lastTripId and reads it as 0.
    await expect(getExportCursor()).resolves.toEqual({ lastLogId: 6059, lastRecordingId: 5, lastTripId: 0 });
  });

  it('round-trips lastTripId (SPEC 0080 RF3)', async () => {
    await setExportCursor({ lastLogId: 1, lastRecordingId: 2, lastTripId: 7 });
    const write = mockExecCalls.find((c) => c.sql.includes('INSERT OR REPLACE INTO app_meta'));
    queueResult({ rows: { _array: [{ value: write?.params[1] }], length: 1 } });
    await expect(getExportCursor()).resolves.toEqual({ lastLogId: 1, lastRecordingId: 2, lastTripId: 7 });
  });

  it('treats a corrupt value as the empty cursor', async () => {
    queueResult({ rows: { _array: [{ value: 'not json' }], length: 1 } });
    await expect(getExportCursor()).resolves.toEqual(EMPTY_EXPORT_CURSOR);
  });
});
