/**
 * SPEC 0026 (§7.1, CA5-adj) — widget_repository.ts: round-trip persistence of
 * pinned widget DIDs in the pinned_widgets SQLite table. Resilient by design:
 * both functions never throw, degrading to DEFAULT_PINNED (load) or a
 * swallowed warning (save) on any SQL failure. Same DDL-auto-succeeds mock
 * pattern as device_repository.test.ts/database.test.ts.
 *
 * SPEC 0034 (contract §8.4) — `loadPinnedWidgets` migrates legacy refs
 * ('IDE00193' → 'DID:0093') and, without valid pins, resolves the VEHICLE
 * default (first identified ones of the persisted discovery) instead of
 * falling straight to DEFAULT_PINNED. `discovery_repository`/`identified_catalog`
 * share the same expo-sqlite mock (same `execAsync`), so a
 * second SELECT queued in `mockResultQueue` serves the SELECT of
 * `discovered_codes` fired by `loadIdentifiedCatalog`.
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

import { loadPinnedWidgets, savePinnedWidgets } from './widget_repository';
import { DEFAULT_PINNED } from '@/lib/sensor_display_catalog';

beforeEach(() => {
  mockExecCalls.length = 0;
  mockResultQueue.length = 0;
  mockFailNext = false;
});

describe('loadPinnedWidgets', () => {
  it('reads DIDs ordered by position and normalizes them (migrates legacy odxId, SPEC 0034/RF4/CA4)', async () => {
    queueResult({ rows: { _array: [{ did: 'IDE00201' }, { did: 'IDE00193' }], length: 2 } });

    const result = await loadPinnedWidgets();

    expect(result).toEqual(['DID:0001', 'DID:0093']);
    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('pinned_widgets');
    expect(selectCall?.sql).toContain('ORDER BY position ASC');
  });

  it('persisted canonical refs pass through as they are', async () => {
    queueResult({ rows: { _array: [{ did: 'PID:0C' }], length: 1 } });

    await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);
  });

  it('falls back to DEFAULT_PINNED and never rejects on a SQL failure', async () => {
    mockFailNext = true;

    await expect(loadPinnedWidgets()).resolves.toEqual([...DEFAULT_PINNED]);
  });

  it('fresh install (no pins, no flag, no discovery) → VAG default == DEFAULT_PINNED', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: empty
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT app_meta: no flag → not configured

    await expect(loadPinnedWidgets()).resolves.toEqual([...DEFAULT_PINNED]);
  });

  it('without pins but with persisted discovery, the default is the vehicle identified ones (RF4)', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: empty
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT app_meta: no flag → not configured
    queueResult({
      rows: {
        _array: [
          { kind: 'PID', id: '0C', status: 'SUPPORTED', payload_length: 2, sample_bytes: '[26,248]', nrc: null },
          { kind: 'PID', id: 'AB', status: 'SUPPORTED', payload_length: 1, sample_bytes: '[1]', nrc: null }
        ],
        length: 2
      }
    });

    await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);
  });

  it('the user unpinned everything (no rows BUT flag configured) → empty list, do NOT restore defaults', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: empty
    queueResult({ rows: { _array: [{ value: '1' }], length: 1 } }); // SELECT app_meta: flag presente → configurado

    await expect(loadPinnedWidgets()).resolves.toEqual([]);
  });
});

describe('loadPinnedWidgets — pins the ECU rejected', () => {
  const rejected = (id: string) => ({ kind: 'DID', id, status: 'NOT_SUPPORTED', payload_length: null, sample_bytes: null, nrc: null });
  const ok = (id: string, bytes: number[]) => ({
    kind: 'PID',
    id,
    status: 'SUPPORTED',
    payload_length: bytes.length,
    sample_bytes: JSON.stringify(bytes),
    nrc: null
  });

  it('drops only the rejected pins and keeps the rest in order', async () => {
    queueResult({ rows: { _array: [{ did: 'DID:0093' }, { did: 'PID:0C' }], length: 2 } }); // SELECT pinned_widgets
    queueResult({ rows: { _array: [rejected('0093'), ok('0C', [26, 248])], length: 2 } }); // SELECT discovered_codes

    await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);
  });

  it('all pins rejected (the old VAG HVAC defaults) → vehicle default from the discovery, essentials first', async () => {
    const codes = [rejected('0093'), rejected('0001'), rejected('0002'), ok('04', [18]), ok('05', [127]), ok('0C', [14, 234])];
    queueResult({ rows: { _array: [{ did: 'DID:0093' }, { did: 'DID:0001' }, { did: 'DID:0002' }], length: 3 } });
    queueResult({ rows: { _array: codes, length: codes.length } }); // rejected refs (engine)
    queueResult({ rows: { _array: [], length: 0 } }); // rejected refs of the other units (SPEC 0062): none
    queueResult({ rows: { _array: codes, length: codes.length } }); // identified catalog

    await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C', 'PID:05', 'PID:04']);
  });
});

describe('savePinnedWidgets', () => {
  it('deletes then inserts one row per DID with its position', async () => {
    await savePinnedWidgets(['IDE00201', 'IDE00193']);

    const deleteCall = mockExecCalls.find((c) => c.sql.includes('DELETE FROM pinned_widgets'));
    expect(deleteCall).toBeDefined();
    const insertCalls = mockExecCalls.filter((c) => c.sql.includes('INSERT INTO pinned_widgets'));
    expect(insertCalls).toHaveLength(2);
    expect(insertCalls[0].params).toEqual(['IDE00201', 0]);
    expect(insertCalls[1].params).toEqual(['IDE00193', 1]);
  });

  it('sets the "configured" flag in app_meta on save (so an empty list survives)', async () => {
    await savePinnedWidgets(['DID:0093']);

    const metaCall = mockExecCalls.find((c) => c.sql.includes('INSERT OR REPLACE INTO app_meta'));
    expect(metaCall).toBeDefined();
    expect(metaCall?.params).toEqual(['pins_configured', '1']);
  });

  it('saving an empty list deletes the rows and sets the flag (zero pin inserts)', async () => {
    await savePinnedWidgets([]);

    expect(mockExecCalls.find((c) => c.sql.includes('DELETE FROM pinned_widgets'))).toBeDefined();
    expect(mockExecCalls.filter((c) => c.sql.includes('INSERT INTO pinned_widgets'))).toHaveLength(0);
    expect(mockExecCalls.find((c) => c.sql.includes('INSERT OR REPLACE INTO app_meta'))?.params).toEqual([
      'pins_configured',
      '1'
    ]);
  });

  it('never rejects on a SQL failure (swallows internally, logs)', async () => {
    mockFailNext = true;

    await expect(savePinnedWidgets(['IDE00193'])).resolves.toBeUndefined();
  });
});
