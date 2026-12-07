import { LATEST_SCHEMA_VERSION } from './migrations';
/**
 * SPEC 0026 (§1.2) — src/db/database.ts: execAsync (shared choke-point,
 * byte-identical promise-wrapper to services/storage.ts's) + initConnectionTables
 * (idempotent DDL for paired_devices + its index + pinned_widgets, run in
 * sequence). Same expo-sqlite mock pattern as services/storage.test.ts.
 */
interface FakeResult {
  rows: { _array: unknown[]; length: number };
  rowsAffected: number;
}

const DEFAULT_RESULT: FakeResult = { rows: { _array: [], length: 0 }, rowsAffected: 0 };
const mockExecCalls: { sql: string; params: unknown[] }[] = [];
let mockFailNext = false;
let mockUserVersion = 0;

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
          if (/^PRAGMA user_version$/i.test(sql.trim())) {
            success?.(tx, { rows: { _array: [{ user_version: mockUserVersion }], length: 1 }, rowsAffected: 0 });
            return;
          }
          success?.(tx, DEFAULT_RESULT);
        }
      };
      cb(tx);
    }
  })
}));

import { execAsync, execBatchAsync, initConnectionTables, resetConnectionTablesForTests } from './database';
import {
  PAIRED_DEVICES_TABLE,
  PINNED_WIDGETS_TABLE,
  APP_META_TABLE,
  DISCOVERED_CODES_TABLE,
  APP_LOGS_TABLE
} from './schema';

beforeEach(() => {
  mockExecCalls.length = 0;
  mockFailNext = false;
  mockUserVersion = 0;
  resetConnectionTablesForTests();
});

describe('execAsync', () => {
  it('resolves with the driver result on success', async () => {
    const result = await execAsync('SELECT 1');
    expect(result).toEqual(DEFAULT_RESULT);
  });

  it('rejects when the underlying SQL call fails', async () => {
    mockFailNext = true;
    await expect(execAsync('SELECT 1')).rejects.toThrow('mock sql failure');
  });
});

describe('initConnectionTables (RF0/RF5)', () => {
  it('creates paired_devices, its index, pinned_widgets, app_meta, discovered_codes, its index, app_logs, its index, recording_sessions and recording_frames, in that order', async () => {
    await initConnectionTables();

    // SPEC 0029: app_logs + index appended (5→7). Fix pins-persistence: app_meta
    // inserted after pinned_widgets (7→8). All previous DDL preserved.
    // SPEC 0044: recording_sessions + recording_frames appended (8→10).
    // SPEC 0052: health_baselines appended (10→11).
    // SPEC 0061: migration v3 (unit_identifications) adds 1 DDL + its seal (16→18).
    // SPEC 0069: migration v4 (trips + trip_chunks) adds 2 DDL + its seal (18→21).
    // SPEC 0065: migration v5 (did_sweep_progress/hits/chunks) adds 3 DDL + its seal (21→25).
    expect(mockExecCalls).toHaveLength(25); // PRAGMA read + 11 DDL v1 + seal 1 + 2 DDL v2 + seal 2 + 1 DDL v3 + seal 3 + 2 DDL v4 + seal 4 + 3 DDL v5 + seal 5
    mockExecCalls.shift();
    expect(mockExecCalls[0].sql).toContain(`CREATE TABLE IF NOT EXISTS ${PAIRED_DEVICES_TABLE}`);
    expect(mockExecCalls[1].sql).toContain('CREATE INDEX IF NOT EXISTS');
    expect(mockExecCalls[1].sql).toContain(PAIRED_DEVICES_TABLE);
    expect(mockExecCalls[2].sql).toContain(`CREATE TABLE IF NOT EXISTS ${PINNED_WIDGETS_TABLE}`);
    expect(mockExecCalls[3].sql).toContain(`CREATE TABLE IF NOT EXISTS ${APP_META_TABLE}`);
    expect(mockExecCalls[4].sql).toContain(`CREATE TABLE IF NOT EXISTS ${DISCOVERED_CODES_TABLE}`);
    expect(mockExecCalls[5].sql).toContain('CREATE INDEX IF NOT EXISTS');
    expect(mockExecCalls[5].sql).toContain(DISCOVERED_CODES_TABLE);
    expect(mockExecCalls[6].sql).toContain(`CREATE TABLE IF NOT EXISTS ${APP_LOGS_TABLE}`);
    expect(mockExecCalls[7].sql).toContain('CREATE INDEX IF NOT EXISTS');
    expect(mockExecCalls[7].sql).toContain(APP_LOGS_TABLE);
    expect(mockExecCalls[8].sql).toContain('CREATE TABLE IF NOT EXISTS recording_sessions');
    expect(mockExecCalls[9].sql).toContain('CREATE TABLE IF NOT EXISTS recording_frames');
    expect(mockExecCalls[10].sql).toContain('CREATE TABLE IF NOT EXISTS health_baselines');
  });

  it('reads user_version first and seals the applied version last (P1-8)', async () => {
    await initConnectionTables();
    expect(mockExecCalls[0].sql).toBe('PRAGMA user_version');
    expect(mockExecCalls[mockExecCalls.length - 1].sql).toBe(`PRAGMA user_version = ${LATEST_SCHEMA_VERSION}`);
  });

  it('skips DDL entirely when the database is already at the latest version', async () => {
    mockUserVersion = LATEST_SCHEMA_VERSION;
    await initConnectionTables();
    expect(mockExecCalls.map((c) => c.sql)).toEqual(['PRAGMA user_version']);
  });

  it('rejects when the database is newer than the app (no silent downgrade)', async () => {
    mockUserVersion = 99;
    await expect(initConnectionTables()).rejects.toThrow(/newer/);
  });

  it('runs only once per process: later calls issue no SQL (R1)', async () => {
    await initConnectionTables();
    mockExecCalls.length = 0;
    await initConnectionTables();
    await initConnectionTables();
    expect(mockExecCalls).toHaveLength(0);
  });

  it('retries on the next call after a failed init', async () => {
    mockFailNext = true;
    await expect(initConnectionTables()).rejects.toThrow();
    mockFailNext = false;
    await expect(initConnectionTables()).resolves.toBeUndefined();
  });

  it('is idempotent: calling it twice does not throw', async () => {
    await initConnectionTables();
    await expect(initConnectionTables()).resolves.toBeUndefined();
  });
});

describe('execBatchAsync', () => {
  it('runs every statement in order inside one transaction', async () => {
    await execBatchAsync([
      { sql: 'INSERT A', params: [1] },
      { sql: 'INSERT B', params: [2] }
    ]);
    expect(mockExecCalls).toEqual([
      { sql: 'INSERT A', params: [1] },
      { sql: 'INSERT B', params: [2] }
    ]);
  });
  it('resolves immediately for an empty batch', async () => {
    await expect(execBatchAsync([])).resolves.toBeUndefined();
    expect(mockExecCalls).toHaveLength(0);
  });
  it('rejects on SQL failure', async () => {
    mockFailNext = true;
    await expect(execBatchAsync([{ sql: 'INSERT A', params: [] }])).rejects.toThrow('mock sql failure');
  });
});
