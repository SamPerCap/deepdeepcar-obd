import { DiscoveredCode, DiscoveredCodeProps } from '@/core/value_objects/discovered_code';
import { InvalidDiscoveredCodeError } from '@/core/exceptions/parse_error';

function baseSupported(overrides: Partial<DiscoveredCodeProps> = {}): DiscoveredCodeProps {
  return {
    kind: 'DID',
    id: '0093',
    ecuAddress: '7E0',
    status: 'SUPPORTED',
    payloadLength: 1,
    sampleBytes: [0x18],
    ...overrides
  };
}

describe('DiscoveredCode (design doc S1)', () => {
  describe('create() — validation order', () => {
    it('accepts a valid SUPPORTED DID code and uppercases id', () => {
      const code = DiscoveredCode.create(baseSupported({ id: '0093' }));

      expect(code.kind).toBe('DID');
      expect(code.id).toBe('0093');
      expect(code.ecuAddress).toBe('7E0');
      expect(code.status).toBe('SUPPORTED');
      expect(code.payloadLength).toBe(1);
      expect(code.sampleBytes).toEqual([0x18]);
      expect(code.nrc).toBeUndefined();
    });

    it('uppercases a lowercase hex id (e.g. PID "0c" -> "0C")', () => {
      const code = DiscoveredCode.create({
        kind: 'PID',
        id: '0c',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 0,
        sampleBytes: []
      });

      expect(code.id).toBe('0C');
    });

    it('1: rejects an invalid kind with InvalidDiscoveredCodeError("kind", ...)', () => {
      expect(() =>
        DiscoveredCode.create({ ...baseSupported(), kind: 'BOGUS' as never })
      ).toThrow(InvalidDiscoveredCodeError);

      try {
        DiscoveredCode.create({ ...baseSupported(), kind: 'BOGUS' as never });
        fail('expected throw');
      } catch (e) {
        expect(e).toBeInstanceOf(InvalidDiscoveredCodeError);
        expect((e as Error).message).toContain('kind');
      }
    });

    it('2: rejects a non-hex id with InvalidDiscoveredCodeError("id", ...)', () => {
      expect(() => DiscoveredCode.create(baseSupported({ id: 'ZZ' }))).toThrow(InvalidDiscoveredCodeError);
    });

    it('2: rejects an empty id', () => {
      expect(() => DiscoveredCode.create(baseSupported({ id: '' }))).toThrow(InvalidDiscoveredCodeError);
    });

    it('3: rejects an empty ecuAddress with InvalidDiscoveredCodeError("ecuAddress", ...)', () => {
      expect(() => DiscoveredCode.create(baseSupported({ ecuAddress: '' }))).toThrow(InvalidDiscoveredCodeError);
    });

    it('4: rejects an invalid status with InvalidDiscoveredCodeError("status", ...)', () => {
      expect(() =>
        DiscoveredCode.create({ ...baseSupported(), status: 'WEIRD' as never })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: SUPPORTED requires both payloadLength and sampleBytes (missing sampleBytes -> coherence error)', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0093',
          ecuAddress: '7E0',
          status: 'SUPPORTED',
          payloadLength: 1
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: SUPPORTED requires both payloadLength and sampleBytes (missing payloadLength -> coherence error)', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0093',
          ecuAddress: '7E0',
          status: 'SUPPORTED',
          sampleBytes: [0x18]
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: SUPPORTED requires payloadLength === sampleBytes.length', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0093',
          ecuAddress: '7E0',
          status: 'SUPPORTED',
          payloadLength: 2,
          sampleBytes: [0x18]
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: SUPPORTED requires a non-negative integer payloadLength', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0093',
          ecuAddress: '7E0',
          status: 'SUPPORTED',
          payloadLength: -1,
          sampleBytes: []
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: non-SUPPORTED statuses must NOT carry payloadLength/sampleBytes', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0091',
          ecuAddress: '7E0',
          status: 'NOT_SUPPORTED',
          payloadLength: 0,
          sampleBytes: []
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('5: SUPPORTED must not carry an nrc', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0093',
          ecuAddress: '7E0',
          status: 'SUPPORTED',
          payloadLength: 1,
          sampleBytes: [0x18],
          nrc: 0x31
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('6: LOCKED requires an nrc (integer 0-255)', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0092',
          ecuAddress: '7E0',
          status: 'LOCKED'
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('6: NEGATIVE requires an nrc', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0092',
          ecuAddress: '7E0',
          status: 'NEGATIVE'
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('6: nrc out of 0-255 range is rejected', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0092',
          ecuAddress: '7E0',
          status: 'LOCKED',
          nrc: 999
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('6: NOT_SUPPORTED must NOT carry an nrc', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0091',
          ecuAddress: '7E0',
          status: 'NOT_SUPPORTED',
          nrc: 0x31
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('6: INCONCLUSIVE must NOT carry an nrc', () => {
      expect(() =>
        DiscoveredCode.create({
          kind: 'DID',
          id: '0091',
          ecuAddress: '7E0',
          status: 'INCONCLUSIVE',
          nrc: 0x31
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });

    it('accepts NOT_SUPPORTED with no extra fields', () => {
      const code = DiscoveredCode.create({
        kind: 'DID',
        id: '0091',
        ecuAddress: '7E0',
        status: 'NOT_SUPPORTED'
      });
      expect(code.status).toBe('NOT_SUPPORTED');
      expect(code.payloadLength).toBeUndefined();
      expect(code.sampleBytes).toBeUndefined();
      expect(code.nrc).toBeUndefined();
    });

    it('accepts LOCKED with nrc:0x33', () => {
      const code = DiscoveredCode.create({
        kind: 'DID',
        id: '0092',
        ecuAddress: '7E0',
        status: 'LOCKED',
        nrc: 0x33
      });
      expect(code.status).toBe('LOCKED');
      expect(code.nrc).toBe(0x33);
    });

    it('accepts INCONCLUSIVE with no extra fields', () => {
      const code = DiscoveredCode.create({
        kind: 'DID',
        id: '0091',
        ecuAddress: '7E0',
        status: 'INCONCLUSIVE'
      });
      expect(code.status).toBe('INCONCLUSIVE');
    });
  });

  describe('immutability', () => {
    it('sampleBytes getter returns a defensive copy (mutating the result does not affect the VO)', () => {
      const code = DiscoveredCode.create(baseSupported({ sampleBytes: [0x18] }));
      const bytes = code.sampleBytes!;
      bytes.push(0xff);

      expect(code.sampleBytes).toEqual([0x18]);
    });
  });

  describe('identityKey()', () => {
    it('returns `${kind}:${ecuAddress}:${id}`', () => {
      const code = DiscoveredCode.create(baseSupported({ kind: 'DID', ecuAddress: '7E0', id: '0093' }));
      expect(code.identityKey()).toBe('DID:7E0:0093');
    });

    it('differs for different kind/ecuAddress/id', () => {
      const a = DiscoveredCode.create(baseSupported({ kind: 'DID', ecuAddress: '7E0', id: '0093' }));
      const b = DiscoveredCode.create({
        kind: 'PID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'SUPPORTED',
        payloadLength: 0,
        sampleBytes: []
      });
      expect(a.identityKey()).not.toBe(b.identityKey());
    });
  });

  describe('equals()', () => {
    it('true for identical props', () => {
      const a = DiscoveredCode.create(baseSupported());
      const b = DiscoveredCode.create(baseSupported());
      expect(a.equals(b)).toBe(true);
    });

    it('false when status differs', () => {
      const a = DiscoveredCode.create(baseSupported());
      const b = DiscoveredCode.create({
        kind: 'DID',
        id: '0093',
        ecuAddress: '7E0',
        status: 'NOT_SUPPORTED'
      });
      expect(a.equals(b)).toBe(false);
    });

    it('false when sampleBytes differ element-wise', () => {
      const a = DiscoveredCode.create(baseSupported({ sampleBytes: [0x18] }));
      const b = DiscoveredCode.create(baseSupported({ sampleBytes: [0x19] }));
      expect(a.equals(b)).toBe(false);
    });

    it('false when nrc differs', () => {
      const a = DiscoveredCode.create({ kind: 'DID', id: '0092', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 });
      const b = DiscoveredCode.create({ kind: 'DID', id: '0092', ecuAddress: '7E0', status: 'NEGATIVE', nrc: 0x10 });
      expect(a.equals(b)).toBe(false);
    });

    it('false when identityKey differs (different ecuAddress)', () => {
      const a = DiscoveredCode.create(baseSupported({ ecuAddress: '7E0' }));
      const b = DiscoveredCode.create(baseSupported({ ecuAddress: '7E1' }));
      expect(a.equals(b)).toBe(false);
    });
  });

  describe('toJSON()/fromJSON() round-trip', () => {
    it('SUPPORTED: round-trips through JSON and yields an equals()-equivalent VO', () => {
      const original = DiscoveredCode.create(baseSupported());
      const json = original.toJSON();
      const restored = DiscoveredCode.fromJSON(json);

      expect(original.equals(restored)).toBe(true);
    });

    it('toJSON() omits undefined optional keys (no payloadLength/sampleBytes/nrc for NOT_SUPPORTED)', () => {
      const code = DiscoveredCode.create({
        kind: 'DID',
        id: '0091',
        ecuAddress: '7E0',
        status: 'NOT_SUPPORTED'
      });
      const json = code.toJSON();

      expect('payloadLength' in json).toBe(false);
      expect('sampleBytes' in json).toBe(false);
      expect('nrc' in json).toBe(false);
    });

    it('toJSON() includes nrc for LOCKED but omits payloadLength/sampleBytes', () => {
      const code = DiscoveredCode.create({
        kind: 'DID',
        id: '0092',
        ecuAddress: '7E0',
        status: 'LOCKED',
        nrc: 0x33
      });
      const json = code.toJSON();

      expect(json.nrc).toBe(0x33);
      expect('payloadLength' in json).toBe(false);
      expect('sampleBytes' in json).toBe(false);
    });

    it('fromJSON() re-validates and throws InvalidDiscoveredCodeError for a corrupt payload', () => {
      expect(() =>
        DiscoveredCode.fromJSON({
          kind: 'DID',
          id: 'ZZZZ',
          ecuAddress: '7E0',
          status: 'NOT_SUPPORTED'
        })
      ).toThrow(InvalidDiscoveredCodeError);
    });
  });
});
