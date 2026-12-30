/**
 * SPEC 0007 (Local Data Persistence) — storage.ts smoke suite.
 *
 * Lightweight per the user's priority (personal-use app): mocks expo-sqlite
 * (native module, not runnable in jest) and verifies each of the 4 public
 * functions drives the right SQL/params on the happy path, plus one error
 * path to exercise the reject branch of execAsync (CA1, CA2, CA3).
 */

// --- top of services/storage.test.ts ---
interface FakeResult {
  rows: { _array: unknown[]; length: number };
  rowsAffected: number;
  insertId?: number;
}

// Test-controlled state: what the next executeSql should return.
const mockExecCalls: { sql: string; params: unknown[] }[] = [];
let mockNextResult: FakeResult = { rows: { _array: [], length: 0 }, rowsAffected: 0 };
let mockFailNext = false; // set true to exercise the errorCb → reject path

function setNextResult(r: Partial<FakeResult>): void {
  mockNextResult = { rows: { _array: [], length: 0 }, rowsAffected: 0, ...r };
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
          success?.(tx, mockNextResult);
        }
      };
      cb(tx);
    }
  })
}));

import { initDatabase, insertReading, getRecentReadings, deleteOlderThan } from './storage';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const baseReading: SensorReadingResponseDTO = {
  did: 'IDE00193',
  value: 12,
  unit: 'bar',
  withinRange: true,
  range: [5, 16]
};

beforeEach(() => {
  mockExecCalls.length = 0;
  mockFailNext = false;
  setNextResult({});
});

describe('initDatabase (CA1)', () => {
  it('creates the readings table and the timestamp index', async () => {
    await initDatabase();

    expect(mockExecCalls[0].sql).toContain('CREATE TABLE IF NOT EXISTS sensor_readings');
    expect(mockExecCalls[1].sql).toContain('CREATE INDEX IF NOT EXISTS');
  });
});

describe('insertReading (CA1)', () => {
  it('emits an INSERT with the reading fields and a numeric timestamp', async () => {
    await insertReading(baseReading);

    const call = mockExecCalls[mockExecCalls.length - 1];
    expect(call.sql).toContain('INSERT INTO sensor_readings');
    expect(call.params[0]).toBe('IDE00193');
    expect(call.params[1]).toBe(12);
    expect(call.params[2]).toBe('bar');
    expect(typeof call.params[3]).toBe('number');
  });
});

describe('getRecentReadings (CA2)', () => {
  it('maps rows._array and returns them in ASC order', async () => {
    setNextResult({
      rows: {
        _array: [
          { id: 2, did: 'IDE00193', value: 12, unit: 'bar', timestamp: 200 },
          { id: 1, did: 'IDE00193', value: 5, unit: 'bar', timestamp: 100 }
        ],
        length: 2
      }
    });

    const result = await getRecentReadings('IDE00193');

    expect(result.map((r) => r.timestamp)).toEqual([100, 200]);
  });

  it('asks only for the readings of that sensor, newest first up to the limit', async () => {
    await getRecentReadings('PID:05', 20);

    const call = mockExecCalls[mockExecCalls.length - 1];
    expect(call.sql).toMatch(/WHERE did = \?\s+ORDER BY timestamp DESC LIMIT \?/);
    expect(call.params).toEqual(['PID:05', 20]);
  });
});

describe('deleteOlderThan (CA3)', () => {
  it('returns the number of rows affected', async () => {
    setNextResult({ rowsAffected: 3 });

    const result = await deleteOlderThan(123);

    expect(result).toBe(3);
  });
});

describe('error path (CA1/CA4 groundwork)', () => {
  it('rejects the promise when the underlying SQL call fails', async () => {
    mockFailNext = true;

    await expect(insertReading(baseReading)).rejects.toThrow('mock sql failure');
  });
});
