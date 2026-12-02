/**
 * SPEC 0028 (contract §5.4) — discovery_repository.ts: round-trip persistence
 * of the discovered-codes catalog (`discovered_codes` table) per
 * (vehicleId, ecuAddress). Same DDL-auto-succeeds + result-queue mock pattern
 * as widget_repository.test.ts/device_repository.test.ts (mocks `expo-sqlite`
 * directly, not `@/db/database`).
 *
 * Unlike widget_repository (resilient by design, swallows save failures),
 * discovery_repository's `save` is deliberately NOT resilient (contract §5.3):
 * a SQL failure propagates so the screen can surface it — persisting the
 * discovered catalog is the whole point of this screen. `load` stays
 * resilient (null on any failure), matching the rest of the app's read path.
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
  return /^\s*CREATE (TABLE|INDEX)/i.test(sql);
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

import { saveDiscoveryReport, loadDiscoveryReport, discoveryRepository } from './discovery_repository';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';

beforeEach(() => {
  mockExecCalls.length = 0;
  mockResultQueue.length = 0;
  mockFailNext = false;
});

describe('saveDiscoveryReport', () => {
  it('deletes existing rows for (vehicleId, ecuAddress) then inserts one row per SUPPORTED code with correct types', async () => {
    const code = DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 2,
      sampleBytes: [0x01, 0x02]
    });
    const report = DiscoveryReport.create('v1', '7E0', [code]);

    await saveDiscoveryReport(report);

    const deleteCall = mockExecCalls.find((c) => c.sql.includes('DELETE FROM discovered_codes'));
    expect(deleteCall).toBeDefined();
    expect(deleteCall?.params).toEqual(['v1', '7E0']);

    const insertCalls = mockExecCalls.filter((c) => c.sql.includes('INSERT INTO discovered_codes'));
    expect(insertCalls).toHaveLength(1);
    const [vehicleId, ecuAddress, kind, id, status, payloadLength, sampleBytes, nrc, lastSeenAt] = insertCalls[0].params;
    expect([vehicleId, ecuAddress, kind, id, status, payloadLength, sampleBytes, nrc]).toEqual([
      'v1',
      '7E0',
      'DID',
      '0093',
      'SUPPORTED',
      2,
      '[1,2]',
      null
    ]);
    expect(typeof lastSeenAt).toBe('number');
  });

  it('serializes NEGATIVE/LOCKED codes with null payload/sampleBytes and a numeric nrc', async () => {
    const code = DiscoveredCode.create({ kind: 'DID', id: '0094', ecuAddress: '7E0', status: 'LOCKED', nrc: 51 });
    const report = DiscoveryReport.create('v1', '7E0', [code]);

    await saveDiscoveryReport(report);

    const insertCall = mockExecCalls.find((c) => c.sql.includes('INSERT INTO discovered_codes'));
    const [, , , , status, payloadLength, sampleBytes, nrc] = insertCall!.params;
    expect(status).toBe('LOCKED');
    expect(payloadLength).toBeNull();
    expect(sampleBytes).toBeNull();
    expect(nrc).toBe(51);
  });

  it('inserts one row per code when the report has several codes', async () => {
    const codes = [
      DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
      DiscoveredCode.create({
        kind: 'DID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 1,
        sampleBytes: [1]
      })
    ];
    const report = DiscoveryReport.create('v1', '7E0', codes);

    await saveDiscoveryReport(report);

    const insertCalls = mockExecCalls.filter((c) => c.sql.includes('INSERT INTO discovered_codes'));
    expect(insertCalls).toHaveLength(2);
  });

  it('rejects (propagates) on a SQL failure, unlike the resilient widget/pinned repositories', async () => {
    mockFailNext = true;
    const report = DiscoveryReport.create('v1', '7E0', []);

    await expect(saveDiscoveryReport(report)).rejects.toThrow('mock sql failure');
  });
});

describe('loadDiscoveryReport', () => {
  it('reconstructs a SUPPORTED code from its row (round-trip)', async () => {
    queueResult({
      rows: {
        _array: [{ kind: 'DID', id: '0093', status: 'SUPPORTED', payload_length: 2, sample_bytes: '[1,2]', nrc: null }],
        length: 1
      }
    });

    const report = await loadDiscoveryReport('v1', '7E0');

    expect(report).not.toBeNull();
    expect(report!.vehicleId).toBe('v1');
    expect(report!.ecuAddress).toBe('7E0');
    expect(report!.codes).toHaveLength(1);
    expect(report!.codes[0].status).toBe('SUPPORTED');
    expect(report!.codes[0].sampleBytes).toEqual([1, 2]);
    expect(report!.codes[0].payloadLength).toBe(2);

    const selectCall = mockExecCalls.find((c) => c.sql.includes('SELECT'));
    expect(selectCall?.sql).toContain('discovered_codes');
    expect(selectCall?.params).toEqual(['v1', '7E0']);
  });

  it('reconstructs a LOCKED code with nrc, converting null payload/sampleBytes to undefined without throwing (coherence)', async () => {
    queueResult({
      rows: {
        _array: [{ kind: 'DID', id: '0094', status: 'LOCKED', payload_length: null, sample_bytes: null, nrc: 51 }],
        length: 1
      }
    });

    const report = await loadDiscoveryReport('v1', '7E0');

    expect(report!.codes[0].status).toBe('LOCKED');
    expect(report!.codes[0].nrc).toBe(51);
    expect(report!.codes[0].payloadLength).toBeUndefined();
    expect(report!.codes[0].sampleBytes).toBeUndefined();
  });

  it('returns null when no rows exist for the pair', async () => {
    queueResult({ rows: { _array: [], length: 0 } });

    await expect(loadDiscoveryReport('v1', '7E0')).resolves.toBeNull();
  });

  it('returns null (never rejects) on a SQL failure', async () => {
    mockFailNext = true;

    await expect(loadDiscoveryReport('v1', '7E0')).resolves.toBeNull();
  });
});

describe('discoveryRepository singleton', () => {
  it('exposes save/load bound to the module-level functions (ICodeCatalogRepository shape)', () => {
    expect(discoveryRepository.save).toBe(saveDiscoveryReport);
    expect(discoveryRepository.load).toBe(loadDiscoveryReport);
  });
});
