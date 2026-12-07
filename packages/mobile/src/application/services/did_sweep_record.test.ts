import {
  bytesToHex,
  chunkStats,
  hexToBytes,
  hitsToCodes,
  isProtectedResult,
  toHits,
  type SweepDidResult
} from '@/application/services/did_sweep_record';
import { mergeCodes } from '@/application/services/code_merge';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';

const LONG = Array.from({ length: 40 }, (_, i) => (i * 7) & 0xff);

describe('SPEC 0065 raw record encoding', () => {
  it('hex round trip keeps every byte, uppercase, no separators', () => {
    expect(bytesToHex([0x00, 0x0a, 0xff])).toBe('000AFF');
    expect(hexToBytes(bytesToHex(LONG))).toEqual(LONG);
  });

  it('a long positive answer becomes a hit with its full payload and session', () => {
    const results: SweepDidResult[] = [
      { did: 0x1146, status: 'SUPPORTED', session: '01', bytes: LONG },
      { did: 0x1147, status: 'NOT_SUPPORTED', session: '01' },
      { did: 0x1150, status: 'SUPPORTED', session: '03', bytes: [0x01] }
    ];
    expect(toHits('7E0', results)).toEqual([
      { ecu: '7E0', did: '1146', bytesHex: bytesToHex(LONG), length: 40, session: '01' },
      { ecu: '7E0', did: '1150', bytesHex: '01', length: 1, session: '03' }
    ]);
  });

  it('chunk statistics count positives, NRCs (31 for not supported), no answers and errors', () => {
    const results: SweepDidResult[] = [
      { did: 1, status: 'SUPPORTED', session: '01', bytes: [1] },
      { did: 2, status: 'NOT_SUPPORTED', session: '01' },
      { did: 3, status: 'NOT_SUPPORTED', session: '01' },
      { did: 4, status: 'LOCKED', session: '01', nrc: 0x33 },
      { did: 5, status: 'NEGATIVE', session: '01', nrc: 0x22 },
      { did: 6, status: 'NO_RESPONSE', session: '01' },
      { did: 7, status: 'ERROR', session: '01', error: 'busy' }
    ];
    expect(chunkStats(results, 900)).toEqual({ n: 7, positive: 1, nrcCounts: { '31': 2, '33': 1, '22': 1 }, noResponse: 1, errors: 1, durationMs: 900 });
  });

  it('protected = LOCKED or NRC 22/7E/7F, never 31', () => {
    expect(isProtectedResult({ did: 1, status: 'LOCKED', session: '01', nrc: 0x33 })).toBe(true);
    expect(isProtectedResult({ did: 1, status: 'NEGATIVE', session: '01', nrc: 0x22 })).toBe(true);
    expect(isProtectedResult({ did: 1, status: 'NEGATIVE', session: '01', nrc: 0x7f })).toBe(true);
    expect(isProtectedResult({ did: 1, status: 'NEGATIVE', session: '01', nrc: 0x12 })).toBe(false);
    expect(isProtectedResult({ did: 1, status: 'NOT_SUPPORTED', session: '01' })).toBe(false);
  });

  it('AC4: hits merge into discovery codes in full and never downgrade an existing SUPPORTED code', () => {
    const existing = DiscoveredCode.create({ kind: 'DID', id: '2203', ecuAddress: '714', status: 'SUPPORTED', payloadLength: 3, sampleBytes: [0, 0x3c, 0x8d] });
    const rejected = DiscoveredCode.create({ kind: 'DID', id: '1146', ecuAddress: '714', status: 'NOT_SUPPORTED' });
    const codes = hitsToCodes(toHits('714', [{ did: 0x1146, status: 'SUPPORTED', session: '03', bytes: LONG }]));
    const merged = mergeCodes([existing, rejected], codes);
    expect(merged.find((c) => c.id === '2203')?.equals(existing)).toBe(true);
    const promoted = merged.find((c) => c.id === '1146');
    expect(promoted?.status).toBe('SUPPORTED');
    expect(promoted?.sampleBytes).toEqual(LONG);
    expect(promoted?.ecuAddress).toBe('714');
  });
});
