/** SPEC 0069 RF4 — SQLite trip store over a fake of execAsync/execBatchAsync. */
const mockExec = jest.fn();
const mockBatch = jest.fn(async (_statements: { sql: string; params?: unknown[] }[]) => undefined);

jest.mock('@/db/database', () => ({
  execAsync: (sql: string, params?: unknown[]) => mockExec(sql.trim(), params),
  execBatchAsync: (statements: { sql: string; params?: unknown[] }[]) => mockBatch(statements),
  initConnectionTables: jest.fn(async () => undefined)
}));

import { sqliteTripStore } from './trip_repository';
import type { TripMeta } from '@/lib/trip_format';

const META: TripMeta = {
  startedAt: 1000,
  endedAt: null,
  endReason: null,
  appVersion: '0.1.0',
  signals: [],
  scheduler: { targetsMs: { fast: 500, medium: 7500, slow: 60000 }, periodsMs: { fast: 500, medium: 7500, slow: 60000 }, rps: null }
};
const rows = (arr: unknown[], extra: Record<string, unknown> = {}) => ({ rows: { _array: arr }, ...extra });

beforeEach(() => {
  mockExec.mockReset();
  mockBatch.mockClear();
});

describe('sqliteTripStore (SPEC 0069 RF4)', () => {
  it('writes a chunk and the running totals in ONE transaction', async () => {
    await sqliteTripStore.appendChunk(7, 3, { s: [[0, 10, 1], [0, 20, 2]], e: [] }, META);
    expect(mockBatch).toHaveBeenCalledTimes(1);
    const [statements] = mockBatch.mock.calls[0];
    expect(statements).toHaveLength(2);
    expect(statements[0].sql).toMatch(/INSERT OR REPLACE INTO trip_chunks/);
    expect(statements[0].params?.slice(0, 2)).toEqual([7, 3]);
    expect(statements[1].sql).toMatch(/UPDATE trips SET meta_json = \?, bytes = bytes \+ \?, samples = samples \+ \?/);
    expect(statements[1].params?.[2]).toBe(2);
    expect(mockExec).not.toHaveBeenCalled();
  });

  it('loads a trip with its chunks in seq order', async () => {
    mockExec
      .mockResolvedValueOnce(rows([{ id: 7, started_at: 1000, ended_at: 2000, end_reason: 'user', meta_json: JSON.stringify(META), bytes: 40, samples: 2 }]))
      .mockResolvedValueOnce(rows([{ payload: JSON.stringify({ s: [[0, 10, 1]], e: [] }) }, { payload: JSON.stringify({ s: [[0, 20, 2]], e: [] }) }]));
    const trip = await sqliteTripStore.loadTrip(7);
    expect(trip?.summary).toEqual({ id: 7, startedAt: 1000, endedAt: 2000, endReason: 'user', bytes: 40, samples: 2 });
    expect(trip?.chunks.map((c) => c.s[0][2])).toEqual([1, 2]);
    expect(mockExec.mock.calls[1][0]).toMatch(/ORDER BY seq/);
  });

  it('closes open trips as interrupted and deletes chunks with their trip', async () => {
    mockExec.mockResolvedValueOnce(rows([], { rowsAffected: 2 }));
    expect(await sqliteTripStore.closeOpenTrips(5000)).toBe(2);
    expect(mockExec.mock.calls[0][0]).toMatch(/end_reason = 'interrupted' WHERE ended_at IS NULL/);
    await sqliteTripStore.deleteTrips([1, 2]);
    const [statements] = mockBatch.mock.calls[0];
    expect(statements.map((s) => s.sql.split(' WHERE')[0])).toEqual([
      'DELETE FROM trip_chunks',
      'DELETE FROM trips',
      'DELETE FROM trip_chunks',
      'DELETE FROM trips'
    ]);
    await sqliteTripStore.deleteTrips([]);
    expect(mockBatch).toHaveBeenCalledTimes(1);
  });
});
