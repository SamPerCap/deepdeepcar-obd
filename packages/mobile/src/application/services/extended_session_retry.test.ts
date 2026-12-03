import { retryInExtendedSession, retryableDidIds, type ExtendedRetryPorts } from './extended_session_retry';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { IUdsDidScanner } from '@/core/interfaces/uds_did_scanner';

const did = (id: string, ecu: string, status: DiscoveredCode['status'], nrc?: number, bytes?: number[]): DiscoveredCode =>
  DiscoveredCode.create({
    kind: 'DID',
    id,
    ecuAddress: ecu,
    status,
    nrc,
    payloadLength: bytes?.length,
    sampleBytes: bytes
  });

const ENGINE = DiscoveryReport.create('v1', '7E0', [
  did('0010', '7E0', 'NEGATIVE', 0x7f),
  did('0020', '7E0', 'LOCKED', 0x33),
  did('0031', '7E0', 'NOT_SUPPORTED'),
  did('0093', '7E0', 'SUPPORTED', undefined, [1])
]);
const TCM = DiscoveryReport.create('v1', '7E1', [did('0040', '7E1', 'NEGATIVE', 0x7f)]);
const CLEAN = DiscoveryReport.create('v1', '7E2', [did('0050', '7E2', 'SUPPORTED', undefined, [2])]);

function ports(over: Partial<ExtendedRetryPorts> = {}) {
  const saved: DiscoveryReport[] = [];
  const scanned: Record<string, number[]> = {};
  const scannerFor = (ecu: string): IUdsDidScanner => ({
    scanRange: jest.fn(),
    scanIds: jest.fn(async (ids: readonly number[]) => {
      scanned[ecu] = [...ids];
      // 0010 answers in the extended session; 0020 stays locked.
      return ids.map((n) =>
        n === 0x10 ? did('0010', ecu, 'SUPPORTED', undefined, [0x12, 0x34]) : did(n.toString(16).toUpperCase().padStart(4, '0'), ecu, 'LOCKED', 0x33)
      );
    })
  });
  const p: ExtendedRetryPorts = {
    loadReports: jest.fn(async () => [ENGINE, TCM, CLEAN]),
    save: jest.fn(async (r: DiscoveryReport) => void saved.push(r)),
    openExtendedSession: jest.fn(async () => true),
    scannerFor,
    delayMs: 0,
    ...over
  };
  return { p, saved, scanned };
}

describe('retryableDidIds', () => {
  it('only protected DIDs (LOCKED, NRC 0x7F/0x7E/0x22), same definition as the Explorer', () => {
    expect(retryableDidIds(ENGINE)).toEqual([0x10, 0x20]);
    expect(retryableDidIds(CLEAN)).toEqual([]);
    const other = DiscoveryReport.create('v1', '7E3', [did('0060', '7E3', 'NEGATIVE', 0x12), did('0061', '7E3', 'NEGATIVE', 0x22)]);
    expect(retryableDidIds(other)).toEqual([0x61]);
  });
});

describe('retryInExtendedSession (SPEC 0057)', () => {
  it('promotes the DIDs that answer, keeps the rest, persists per ECU and skips ECUs with nothing to retry', async () => {
    const { p, saved, scanned } = ports();
    const results = await retryInExtendedSession(p, 'v1');
    expect(p.openExtendedSession).toHaveBeenCalledTimes(2);
    expect(scanned).toEqual({ '7E0': [0x10, 0x20], '7E1': [0x40] });
    expect(results).toEqual([
      { ecuAddress: '7E0', sessionRejected: false, retried: 2, promoted: ['0010'], stillProtected: 1 },
      { ecuAddress: '7E1', sessionRejected: false, retried: 1, promoted: [], stillProtected: 1 }
    ]);
    const engine = saved.find((r) => r.ecuAddress === '7E0')!;
    expect(engine.codes.find((c) => c.id === '0010')?.status).toBe('SUPPORTED');
    expect(engine.codes.find((c) => c.id === '0093')?.status).toBe('SUPPORTED');
    expect(engine.codes).toHaveLength(4);
  });

  it('merges by status priority: a fresh LOCKED replaces NEGATIVE', async () => {
    const { p, saved } = ports({ loadReports: jest.fn(async () => [TCM]) });
    await retryInExtendedSession(p, 'v1');
    // NEGATIVE(2) < LOCKED(3): the fresher, more informative LOCKED wins; SUPPORTED is never replaced.
    expect(saved[0].codes[0].status).toBe('LOCKED');
  });

  it('a rejected extended session is reported without probing or saving', async () => {
    const { p, saved, scanned } = ports({ openExtendedSession: jest.fn(async (ecu: string) => ecu !== '7E0') });
    const results = await retryInExtendedSession(p, 'v1');
    expect(results[0]).toEqual({ ecuAddress: '7E0', sessionRejected: true, retried: 0, promoted: [], stillProtected: 2 });
    expect(scanned['7E0']).toBeUndefined();
    expect(saved.map((r) => r.ecuAddress)).toEqual(['7E1']);
  });

  it('nothing persisted → empty result', async () => {
    const { p } = ports({ loadReports: jest.fn(async () => []) });
    await expect(retryInExtendedSession(p, 'v1')).resolves.toEqual([]);
  });
});
