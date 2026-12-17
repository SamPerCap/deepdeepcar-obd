/**
 * SPEC 0044 CA7 — recording retention over an in-memory fake of execAsync
 * that only understands the statements the repository uses.
 */
interface Row {
  id: number;
  started_at: number;
  frame_count?: number;
}
const sessions: Row[] = [];
const frames: { session_id: number; seq: number }[] = [];
const mockExec = jest.fn(async (sql: string, params: (string | number | null)[] = []) => {
  const rows = (arr: unknown[]) => ({ rows: { _array: arr }, insertId: undefined as number | undefined });
  if (sql.includes('WHERE frame_count = 0')) {
    return rows(sessions.filter((r) => r.frame_count === 0).map((r) => ({ id: r.id })));
  }
  if (sql.includes('OFFSET')) {
    const sorted = [...sessions].sort((a, b) => b.started_at - a.started_at || b.id - a.id);
    return rows(sorted.slice(Number(params[0])).map((r) => ({ id: r.id })));
  }
  if (sql.startsWith('DELETE FROM recording_frames')) {
    for (let i = frames.length - 1; i >= 0; i--) if (frames[i].session_id === params[0]) frames.splice(i, 1);
  } else if (sql.startsWith('DELETE FROM recording_sessions')) {
    const i = sessions.findIndex((s) => s.id === params[0]);
    if (i >= 0) sessions.splice(i, 1);
  } else if (sql.startsWith('INSERT OR REPLACE INTO recording_frames')) {
    for (let i = 0; i < params.length; i += 5) frames.push({ session_id: Number(params[i]), seq: Number(params[i + 1]) });
  }
  return rows([]);
});

jest.mock('@/db/database', () => ({
  execAsync: (sql: string, params?: (string | number | null)[]) => mockExec(sql.trim(), params),
  initConnectionTables: jest.fn(async () => undefined)
}));

import {
  FRAME_FLUSH_BATCH,
  MAX_RECORDING_SESSIONS,
  SqliteTraceSink,
  flushActiveTraceSink,
  purgeOldRecordings
} from './session_recording_repository';

beforeEach(() => {
  sessions.length = 0;
  frames.length = 0;
  mockExec.mockClear();
});

describe('purgeOldRecordings (SPEC 0044 CA7)', () => {
  it('keeps at most MAX_RECORDING_SESSIONS (20), deleting the oldest sessions and their frames', async () => {
    for (let id = 1; id <= 25; id++) {
      sessions.push({ id, started_at: 1000 + id });
      frames.push({ session_id: id, seq: 0 });
    }
    const removed = await purgeOldRecordings();
    expect(MAX_RECORDING_SESSIONS).toBe(20);
    expect(removed).toBe(5);
    expect(sessions).toHaveLength(20);
    expect(sessions.map((s) => s.id).sort((a, b) => a - b)[0]).toBe(6);
    expect(frames.some((f) => f.session_id <= 5)).toBe(false);
  });

  it('drops empty sessions (failed connects) first so they never evict real recordings', async () => {
    for (let id = 1; id <= 20; id++) sessions.push({ id, started_at: id, frame_count: 10 });
    for (let id = 21; id <= 24; id++) sessions.push({ id, started_at: id, frame_count: 0 });
    expect(await purgeOldRecordings()).toBe(4);
    expect(sessions.map((s) => s.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it('is a no-op under the cap', async () => {
    sessions.push({ id: 1, started_at: 1 });
    expect(await purgeOldRecordings()).toBe(0);
    expect(sessions).toHaveLength(1);
  });
});

describe('SqliteTraceSink', () => {
  it('buffers frames and writes them in batches plus a final flush', async () => {
    const sink = new SqliteTraceSink(7);
    for (let seq = 0; seq < FRAME_FLUSH_BATCH + 3; seq++) await sink.append({ seq, tMs: seq, dir: 'tx', hex: '' });
    expect(frames).toHaveLength(FRAME_FLUSH_BATCH);
    await sink.flush();
    expect(frames).toHaveLength(FRAME_FLUSH_BATCH + 3);
    expect(frames.every((f) => f.session_id === 7)).toBe(true);
  });

  it('a failed batch rejects that flush but does not poison later ones', async () => {
    const sink = new SqliteTraceSink(1);
    mockExec.mockRejectedValueOnce(new Error('busy'));
    sink.append({ seq: 0, tMs: 0, dir: 'tx', hex: '' });
    await expect(sink.flush()).rejects.toThrow('busy');
    sink.append({ seq: 1, tMs: 1, dir: 'rx', hex: '' });
    await expect(sink.flush()).resolves.toBeUndefined();
    expect(frames.map((f) => f.seq)).toEqual([1]);
  });

  it('SPEC 0080 RF5: flushActiveTraceSink writes the partial batch of the latest sink and never throws', async () => {
    const older = new SqliteTraceSink(1);
    older.append({ seq: 0, tMs: 0, dir: 'tx', hex: '' });
    const latest = new SqliteTraceSink(2);
    for (let seq = 0; seq < FRAME_FLUSH_BATCH - 1; seq++) latest.append({ seq, tMs: seq, dir: 'tx', hex: '' });
    await flushActiveTraceSink();
    expect(frames).toHaveLength(FRAME_FLUSH_BATCH - 1);
    expect(frames.every((f) => f.session_id === 2)).toBe(true);
    latest.append({ seq: 99, tMs: 99, dir: 'rx', hex: '' });
    mockExec.mockRejectedValueOnce(new Error('busy'));
    await expect(flushActiveTraceSink()).resolves.toBeUndefined();
  });
});
