import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport, DiscoveryReportProps } from '@/core/value_objects/discovery_report';
import { InvalidDiscoveredCodeError } from '@/core/exceptions/parse_error';

function codes(): DiscoveredCode[] {
  return [
    DiscoveredCode.create({
      kind: 'DID',
      id: '0093',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    }),
    DiscoveredCode.create({ kind: 'DID', id: '0091', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
    DiscoveredCode.create({ kind: 'DID', id: '0092', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 }),
    DiscoveredCode.create({ kind: 'DID', id: '0094', ecuAddress: '7E0', status: 'INCONCLUSIVE' })
  ];
}

describe('DiscoveryReport (design doc S2)', () => {
  describe('create() — stats derivation', () => {
    it('derives scanned/supported/locked/inconclusive from the codes array', () => {
      const report = DiscoveryReport.create('ibiza-6f', '7E0', codes());

      expect(report.stats).toEqual({ scanned: 4, supported: 1, locked: 1, inconclusive: 1 });
    });

    it('handles an empty codes array (all stats zero)', () => {
      const report = DiscoveryReport.create('ibiza-6f', '7E0', []);

      expect(report.stats).toEqual({ scanned: 0, supported: 0, locked: 0, inconclusive: 0 });
      expect(report.codes).toEqual([]);
    });

    it('does not count NOT_SUPPORTED or NEGATIVE in supported/locked/inconclusive', () => {
      const withNegative = [
        ...codes(),
        DiscoveredCode.create({ kind: 'DID', id: '0095', ecuAddress: '7E0', status: 'NEGATIVE', nrc: 0x10 })
      ];
      const report = DiscoveryReport.create('ibiza-6f', '7E0', withNegative);

      expect(report.stats).toEqual({ scanned: 5, supported: 1, locked: 1, inconclusive: 1 });
    });

    it('rejects an empty vehicleId', () => {
      expect(() => DiscoveryReport.create('', '7E0', [])).toThrow(InvalidDiscoveredCodeError);
    });

    it('rejects an empty ecuAddress', () => {
      expect(() => DiscoveryReport.create('ibiza-6f', '', [])).toThrow(InvalidDiscoveredCodeError);
    });

    it('defensively copies the codes array (mutating the input after create() does not affect the report)', () => {
      const input = codes();
      const report = DiscoveryReport.create('ibiza-6f', '7E0', input);
      input.push(
        DiscoveredCode.create({ kind: 'DID', id: '00FF', ecuAddress: '7E0', status: 'NOT_SUPPORTED' })
      );

      expect(report.codes.length).toBe(4);
    });
  });

  describe('toJSON() — exact shape (CA9)', () => {
    it('produces the documented key order and per-code optional-key omission', () => {
      const report = DiscoveryReport.create('ibiza-6f', '7E0', codes());
      const json = report.toJSON();

      expect(Object.keys(json)).toEqual(['vehicleId', 'ecuAddress', 'codes', 'stats']);
      expect(json.vehicleId).toBe('ibiza-6f');
      expect(json.ecuAddress).toBe('7E0');
      expect(json.stats).toEqual({ scanned: 4, supported: 1, locked: 1, inconclusive: 1 });

      const supportedJson = json.codes.find((c) => c.id === '0093')!;
      expect(supportedJson).toEqual({
        kind: 'DID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 1,
        sampleBytes: [0x18]
      });

      const lockedJson = json.codes.find((c) => c.id === '0092')!;
      expect(lockedJson).toEqual({ kind: 'DID', id: '0092', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 });
    });
  });

  describe('fromJSON() round-trip (CA9)', () => {
    it('round-trips to an equals-equivalent report (same codes, same stats)', () => {
      const original = DiscoveryReport.create('ibiza-6f', '7E0', codes());
      const restored = DiscoveryReport.fromJSON(original.toJSON());

      expect(restored.vehicleId).toBe(original.vehicleId);
      expect(restored.ecuAddress).toBe(original.ecuAddress);
      expect(restored.stats).toEqual(original.stats);
      expect(restored.codes.length).toBe(original.codes.length);
      restored.codes.forEach((code, i) => {
        expect(code.equals(original.codes[i])).toBe(true);
      });
    });

    it('self-heals tampered stats: fromJSON recomputes stats from codes, ignoring the raw stats field', () => {
      const original = DiscoveryReport.create('ibiza-6f', '7E0', codes());
      const raw: DiscoveryReportProps = {
        ...original.toJSON(),
        stats: { scanned: 999, supported: 999, locked: 999, inconclusive: 999 }
      };

      const restored = DiscoveryReport.fromJSON(raw);

      expect(restored.stats).toEqual({ scanned: 4, supported: 1, locked: 1, inconclusive: 1 });
    });

    it('propagates InvalidDiscoveredCodeError when a nested code is corrupt', () => {
      const original = DiscoveryReport.create('ibiza-6f', '7E0', codes());
      const raw = original.toJSON();
      raw.codes[0] = { ...raw.codes[0], id: 'ZZZZ' };

      expect(() => DiscoveryReport.fromJSON(raw)).toThrow(InvalidDiscoveredCodeError);
    });
  });

  describe('codes getter defensive copy', () => {
    it('mutating the returned array does not affect the report', () => {
      const report = DiscoveryReport.create('ibiza-6f', '7E0', codes());
      const arr = report.codes as DiscoveredCode[];
      (arr as unknown[]).push('not-a-code');

      expect(report.codes.length).toBe(4);
    });
  });
});
