/**
 * SPEC 0029 (contract §2.1) — log_repository.ts: SQLite persistence for
 * app_logs (insertLog/getRecentLogs/purgeOld). Same DDL-auto-succeeds mock
 * pattern as widget_repository.test.ts/database.test.ts (mockResultQueue +
 * mockFailNext). Oracles (exact SQL/params, cutoff math) transcribed verbatim
 * from contract §2 and the worked example in §11.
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

import {
  insertLog,
  getRecentLogs,
  getLogsAfter,
  purgeOld,
  enqueueLog,
  flushLogs,
  resetLogQueueForTests,
  LOG_BATCH_SIZE,
  LOG_FLUSH_MS,
  LOG_PURGE_EVERY,
  LOG_IO_MAX_ROWS,
  LOG_IO_TAG,
  LOG_MAX_ROWS
} from './log_repository';
import { initConnectionTables } from '@/db/database';

beforeEach(() => {
  mockExecCalls.length = 0;
  mockResultQueue.length = 0;
  mockFailNext = false;
  resetLogQueueForTests();
});

describe('insertLog (CA1)', () => {
  it('inserts a row with meta JSON-stringified as the 4th param', async () => {
    await insertLog({
      level: 'error',
      tag: 'ble_scanner',
      message: 'connect failed',
      meta: { address: 'AA', error: 'x' },
      timestamp: 1699999999999
    });

    const insertCall = mockExecCalls.find((c) => c.sql.includes('INSERT INTO app_logs'));
    expect(insertCall).toBeDefined();
    expect(insertCall?.params).toEqual([
      'error',
      'ble_scanner',
      'connect failed',
      '{"address":"AA","error":"x"}',
      1699999999999
    ]);
  });

  it('inserts null for the meta param when meta is absent', async () => {
    await insertLog({ level: 'info', tag: 'connection_session', message: 'session established', timestamp: 100 });

    const insertCall = mockExecCalls.find((c) => c.sql.includes('INSERT INTO app_logs'));
    expect(insertCall?.params).toEqual(['info', 'connection_session', 'session established', null, 100]);
  });

  it('propagates a SQL failure (repo does not decide resilience policy for writes)', async () => {
    mockFailNext = true;

    await expect(
      insertLog({ level: 'error', tag: 't', message: 'm', timestamp: 1 })
    ).rejects.toThrow('mock sql failure');
  });
});

describe('getLogsAfter (incremental diagnostics export)', () => {
  it('reads only rows after the given id, newest first, capped', async () => {
    queueResult({
      rows: { _array: [{ id: 9, level: 'info', tag: 't', message: 'm', meta: null, timestamp: 900 }], length: 1 }
    });

    const result = await getLogsAfter(8, 100);

    expect(result.map((l) => l.id)).toEqual([9]);
    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('WHERE id > ?');
    expect(selectCall?.sql).toContain('ORDER BY id DESC');
    expect(selectCall?.params).toEqual([8, 100]);
  });

  it('is resilient: [] on SQL failure', async () => {
    await initConnectionTables();
    mockFailNext = true;
    await expect(getLogsAfter(0, 10)).resolves.toEqual([]);
  });
});

describe('getRecentLogs', () => {
  it('reads the most recent rows without a filter, mapping meta defensively', async () => {
    queueResult({
      rows: {
        _array: [
          { id: 2, level: 'warn', tag: 't', message: 'm', meta: null, timestamp: 200 },
          { id: 1, level: 'info', tag: 't', message: 'm2', meta: '{"a":1}', timestamp: 100 }
        ],
        length: 2
      }
    });

    const result = await getRecentLogs(50);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(2);
    expect(result[0].meta).toBeUndefined();
    expect(result[1].id).toBe(1);
    expect(result[1].meta).toEqual({ a: 1 });

    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('ORDER BY timestamp DESC');
    expect(selectCall?.sql).toContain('LIMIT ?');
    expect(selectCall?.sql).not.toContain('WHERE level = ?');
    expect(selectCall?.params).toEqual([50]);
  });

  it('applies a level filter when given, adding the param before limit', async () => {
    queueResult({ rows: { _array: [], length: 0 } });

    await getRecentLogs(50, 'error');

    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('WHERE level = ?');
    expect(selectCall?.params).toEqual(['error', 50]);
  });

  it('resolves to [] on any SQL failure (resilient, never throws)', async () => {
    mockFailNext = true;

    await expect(getRecentLogs(50)).resolves.toEqual([]);
  });
});

describe('purgeOld (CA3, worked example §11)', () => {
  it('age first, then separate caps for IO rows and the rest (SPEC 0080 RF2)', async () => {
    await purgeOld(1_000_000_000_000);

    const deletes = mockExecCalls.filter((c) => c.sql.includes('DELETE FROM app_logs'));
    expect(deletes).toHaveLength(3);

    expect(deletes[0].sql).toContain('WHERE timestamp < ?');
    expect(deletes[0].params).toEqual([999_740_800_000]);

    expect(deletes[1].sql).toContain('WHERE tag = ? AND id NOT IN (SELECT id FROM app_logs WHERE tag = ? ORDER BY id DESC LIMIT ?)');
    expect(deletes[1].params).toEqual([LOG_IO_TAG, LOG_IO_TAG, LOG_IO_MAX_ROWS]);

    expect(deletes[2].sql).toContain('WHERE tag <> ? AND id NOT IN (SELECT id FROM app_logs WHERE tag <> ? ORDER BY id DESC LIMIT ?)');
    expect(deletes[2].params).toEqual([LOG_IO_TAG, LOG_IO_TAG, LOG_MAX_ROWS]);
  });

  it('caps sized for a long drive: IO rows hold 45 min at the 14.7 req/s of recording 42', () => {
    expect(LOG_IO_TAG).toBe('elm327_io');
    expect(LOG_MAX_ROWS).toBe(20000);
    expect(LOG_IO_MAX_ROWS / 14.7 / 60).toBeGreaterThan(45);
  });

  it('never throws on a SQL failure (housekeeping, resilient)', async () => {
    mockFailNext = true;

    await expect(purgeOld(1_000_000_000_000)).resolves.toBeUndefined();
  });
});

describe('enqueueLog / flushLogs (R1 batching, R2 periodic purge)', () => {
  const entry = (i: number) => ({ level: 'debug' as const, tag: 't', message: `m${i}`, timestamp: i });
  const inserts = () => mockExecCalls.filter((c) => c.sql.startsWith('INSERT INTO app_logs'));

  beforeAll(async () => {
    await initConnectionTables(); // migrations already applied: the other cases see no DDL
  });
  afterEach(() => jest.useRealTimers());

  it('does not touch SQLite until the batch fills, then writes it in one go', async () => {
    for (let i = 0; i < LOG_BATCH_SIZE - 1; i++) enqueueLog(entry(i));
    expect(mockExecCalls).toHaveLength(0);
    enqueueLog(entry(99));
    await flushLogs(); // waits for the flush already started (empty buffer -> no-op)
    await new Promise((r) => setImmediate(r));
    expect(inserts()).toHaveLength(LOG_BATCH_SIZE);
    expect(inserts()[0].params).toEqual(['debug', 't', 'm0', null, 0]);
    expect(mockExecCalls.some((c) => /^\s*(CREATE|PRAGMA)/.test(c.sql))).toBe(false);
  });

  it('flushes a partial batch after LOG_FLUSH_MS', async () => {
    jest.useFakeTimers();
    enqueueLog(entry(1));
    enqueueLog(entry(2));
    jest.advanceTimersByTime(LOG_FLUSH_MS - 1);
    expect(inserts()).toHaveLength(0);
    jest.advanceTimersByTime(1);
    jest.useRealTimers();
    await new Promise((r) => setImmediate(r));
    expect(inserts().map((c) => c.params[2])).toEqual(['m1', 'm2']);
  });

  it('flushLogs on an empty queue issues no SQL', async () => {
    await flushLogs();
    expect(mockExecCalls).toHaveLength(0);
  });

  it('swallows a SQL failure and drops the batch (logger never breaks the app)', async () => {
    enqueueLog(entry(1));
    mockFailNext = true;
    await expect(flushLogs()).resolves.toBeUndefined();
    mockFailNext = false;
    mockExecCalls.length = 0;
    await flushLogs();
    expect(inserts()).toHaveLength(0);
  });

  it('purges once every LOG_PURGE_EVERY written rows', async () => {
    const rounds = LOG_PURGE_EVERY / LOG_BATCH_SIZE;
    for (let r = 0; r < rounds; r++) {
      for (let i = 0; i < LOG_BATCH_SIZE - 1; i++) enqueueLog(entry(i));
      await flushLogs();
    }
    const deletesBefore = mockExecCalls.filter((c) => c.sql.includes('DELETE FROM app_logs')).length;
    expect(deletesBefore).toBe(0); // 20 batches of 24 = 480 < 500
    for (let i = 0; i < 20; i++) enqueueLog(entry(i));
    await flushLogs();
    expect(mockExecCalls.filter((c) => c.sql.includes('DELETE FROM app_logs'))).toHaveLength(3);
  });
});
