/**
 * SPEC 0026 (§2, RF0, CA0) — device_repository.ts. REPLACES device_api.ts
 * (axios/HTTP, deleted — see device_api.test.ts removal) with 100% local
 * SQLite persistence. Same expo-sqlite mock pattern as storage.ts/database.ts:
 * DDL statements auto-succeed (their result content is irrelevant to callers),
 * while SELECT/INSERT/UPDATE results are queued in call order so multi-statement
 * flows (reconnectDevice's UPDATE then SELECT) can be modeled precisely.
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

import { getSavedDevices, saveDevice, reconnectDevice } from './device_repository';

const getSpy = jest.fn();
(globalThis as { fetch?: unknown }).fetch = getSpy;

beforeEach(() => {
  mockExecCalls.length = 0;
  mockResultQueue.length = 0;
  mockFailNext = false;
  getSpy.mockClear();
});

describe('getSavedDevices (RF0, CA0)', () => {
  it('reads paired_devices ordered by last_connected_at DESC, mapped to PairedDevice', async () => {
    queueResult({
      rows: {
        _array: [
          { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', last_connected_at: 200 },
          { address: '11:22:33:44:55:66', name: 'Older device', type: 'BLE', last_connected_at: 100 }
        ],
        length: 2
      }
    });

    const result = await getSavedDevices();

    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('ORDER BY last_connected_at DESC');
    expect(result).toEqual([
      { address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 200 },
      { address: '11:22:33:44:55:66', name: 'Older device', type: 'BLE', lastConnectedAt: 100 }
    ]);
  });

  it('never touches axios/fetch (CA0: cero red)', async () => {
    queueResult({ rows: { _array: [], length: 0 } });
    await getSavedDevices();
    expect(getSpy).not.toHaveBeenCalled();
  });
});

describe('saveDevice (RF0, CA0)', () => {
  it('upserts by address (ON CONFLICT) and returns the persisted record', async () => {
    queueResult({});

    const result = await saveDevice({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' }, 12345);

    const upsertCall = mockExecCalls.find((c) => c.sql.includes('INSERT INTO paired_devices'));
    expect(upsertCall?.sql).toContain('ON CONFLICT(address)');
    expect(upsertCall?.params).toEqual(['AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro', 'BLE', 12345]);
    expect(result).toEqual({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 12345 });
  });

  it('defaults `now` to Date.now() when not provided', async () => {
    queueResult({});
    const before = Date.now();

    const result = await saveDevice({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });

    expect(result.lastConnectedAt).toBeGreaterThanOrEqual(before);
    expect(result.lastConnectedAt).toBeLessThanOrEqual(Date.now());
  });

  it('never touches axios/fetch (CA0)', async () => {
    queueResult({});
    await saveDevice({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });
    expect(getSpy).not.toHaveBeenCalled();
  });
});

describe('reconnectDevice (RF0, CA0)', () => {
  it('bumps last_connected_at and returns the updated record when the address exists', async () => {
    queueResult({ rowsAffected: 1 }); // UPDATE
    queueResult({
      rows: {
        _array: [{ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', last_connected_at: 999 }],
        length: 1
      }
    }); // SELECT that follows

    const result = await reconnectDevice('AA:BB:CC:DD:EE:FF', 999);

    const updateCall = mockExecCalls.find((c) => c.sql.includes('UPDATE paired_devices'));
    expect(updateCall?.params).toEqual([999, 'AA:BB:CC:DD:EE:FF']);
    expect(result).toEqual({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE', lastConnectedAt: 999 });
  });

  it('returns null when rowsAffected is 0 (address not found)', async () => {
    queueResult({ rowsAffected: 0 });

    const result = await reconnectDevice('NO:PE:XX:XX:XX:XX', 999);

    expect(result).toBeNull();
  });

  it('never touches axios/fetch (CA0)', async () => {
    queueResult({ rowsAffected: 0 });
    await reconnectDevice('AA:BB:CC:DD:EE:FF');
    expect(getSpy).not.toHaveBeenCalled();
  });
});
