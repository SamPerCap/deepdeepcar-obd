/**
 * SPEC 0026 (§7.1, CA5-adj) — widget_repository.ts: round-trip persistence of
 * pinned widget DIDs in the pinned_widgets SQLite table. Resilient by design:
 * both functions never throw, degrading to DEFAULT_PINNED (load) or a
 * swallowed warning (save) on any SQL failure. Same DDL-auto-succeeds mock
 * pattern as device_repository.test.ts/database.test.ts.
 *
 * SPEC 0034 (contract §8.4) — `loadPinnedWidgets` migra refs legadas
 * ('IDE00193' → 'DID:0093') y, sin pins válidos, resuelve el default DEL
 * VEHÍCULO (primeros identificados del descubrimiento persistido) en vez de
 * caer directo a DEFAULT_PINNED. `discovery_repository`/`identified_catalog`
 * comparten el mismo mock de expo-sqlite (mismo `execAsync`), así que un
 * segundo SELECT encolado en `mockResultQueue` sirve al SELECT de
 * `discovered_codes` disparado por `loadIdentifiedCatalog`.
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

  it('las refs canónicas persistidas pasan tal cual', async () => {
    queueResult({ rows: { _array: [{ did: 'PID:0C' }], length: 1 } });

    await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);
  });

  it('falls back to DEFAULT_PINNED and never rejects on a SQL failure', async () => {
    mockFailNext = true;

    await expect(loadPinnedWidgets()).resolves.toEqual([...DEFAULT_PINNED]);
  });

  it('instalación nueva (sin pins, sin flag, sin descubrimiento) → default VAG == DEFAULT_PINNED', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: vacío
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT app_meta: sin flag → no configurado

    await expect(loadPinnedWidgets()).resolves.toEqual([...DEFAULT_PINNED]);
  });

  it('sin pins pero con descubrimiento persistido, el default son los identificados del vehículo (RF4)', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: vacío
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT app_meta: sin flag → no configurado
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

  it('el usuario desancló todo (sin filas PERO flag configurado) → lista vacía, NO reponer defaults', async () => {
    queueResult({ rows: { _array: [], length: 0 } }); // SELECT pinned_widgets: vacío
    queueResult({ rows: { _array: [{ value: '1' }], length: 1 } }); // SELECT app_meta: flag presente → configurado

    await expect(loadPinnedWidgets()).resolves.toEqual([]);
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

  it('marca el flag "configurado" en app_meta al guardar (para que una lista vacía sobreviva)', async () => {
    await savePinnedWidgets(['DID:0093']);

    const metaCall = mockExecCalls.find((c) => c.sql.includes('INSERT OR REPLACE INTO app_meta'));
    expect(metaCall).toBeDefined();
    expect(metaCall?.params).toEqual(['pins_configured', '1']);
  });

  it('guardar una lista vacía borra las filas y marca el flag (cero inserts de pins)', async () => {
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
