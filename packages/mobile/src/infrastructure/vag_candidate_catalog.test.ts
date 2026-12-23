import catalogJson from '@/infrastructure/vag_candidate_catalog.json';
import { confirmedCandidates, loadVagCandidates } from '@/infrastructure/vag_candidate_loader';
import { vagCandidateCatalogSchema } from '@/infrastructure/vag_candidate_schema';
import { catalogIndex, engineCatalogDids, toOdxFormula, unitCatalogDids } from '@/infrastructure/sensor_catalog_loader';
import { decodeCandidate, type ProbableCandidate } from '@/core/value_objects/vag_candidate';
import { formulaStrategies } from '@/infrastructure/odx_formula_strategies';
import type { BytesLinearDecode, SensorDefinition } from '@/core/value_objects/sensor_definition';

/** SPEC 0085: states and decoding of the candidate formulas. */

type Raw = Record<string, unknown>;
const entry = (code: string): Raw => structuredClone(catalogJson.entries.find((e) => e.code === code)) as unknown as Raw;
const accepts = (e: Raw): boolean =>
  vagCandidateCatalogSchema.safeParse({ attribution: catalogJson.attribution, packSha256: catalogJson.packSha256, entries: [e] }).success;

describe('state rules (AC3)', () => {
  it('the bundled entries pass one by one', () => {
    for (const code of ['1124', '177D', '1004']) expect(accepts(entry(code))).toBe(true);
  });

  it('confirmed needs evidence with at least 3 reads, and a sensor text', () => {
    const e = entry('1124');
    expect(accepts({ ...e, evidence: undefined })).toBe(false);
    expect(accepts({ ...e, evidence: { ...(e.evidence as Raw), pairs: 2 } })).toBe(false);
    expect(accepts({ ...e, sensor: undefined })).toBe(false);
  });

  it('a formula of another length is neither confirmed nor probable', () => {
    expect(accepts({ ...entry('1124'), bytes: 1 })).toBe(false);
    expect(accepts({ ...entry('177D'), bytes: 1 })).toBe(false);
    expect(accepts({ ...entry('177D'), bytes: 4 })).toBe(false);
  });

  it('a confirmed code has been read; a probable one may not have been yet', () => {
    expect(accepts({ ...entry('1124'), bytes: null })).toBe(false);
    expect(accepts({ ...entry('177D'), bytes: null })).toBe(true);
  });

  it('rejected carries a reason and never a decode', () => {
    const e = entry('1004');
    expect(accepts({ ...e, reason: '' })).toBe(false);
    expect(accepts({ ...e, decode: entry('177D').decode })).toBe(false);
  });

  it('probable carries no evidence, so nobody mistakes it for confirmed', () => {
    expect(accepts({ ...entry('177D'), evidence: entry('1124').evidence })).toBe(false);
  });

  it('refuses a file without the OBDb licence, and repeated codes', () => {
    const file = { packSha256: catalogJson.packSha256, entries: [entry('1124')] };
    expect(vagCandidateCatalogSchema.safeParse({ ...file, attribution: 'Data: somebody' }).success).toBe(false);
    expect(vagCandidateCatalogSchema.safeParse({ ...file, attribution: catalogJson.attribution, entries: [entry('1124'), entry('1124')] }).success).toBe(false);
  });
});

describe('states of the bundled catalog', () => {
  const stateOf = (key: string): string | undefined => loadVagCandidates().get(key)?.state;

  it('confirmed: exactly the ones that agree with a known signal', () => {
    expect(confirmedCandidates().map((d) => (d.ecu ? `${d.code}@${d.ecu}` : d.code))).toEqual(['1124', '1513', '159F', '15B7', '15C0', '220C@714', '22B8@714']);
  });

  it('without a real comparison they stay probable', () => {
    for (const code of ['177D', '1282', '15D4', '1511', '1146', '1130']) expect(stateOf(`DID:${code}`)).toBe('probable');
  });

  it('known wrong, other engines and missing bytes are rejected', () => {
    for (const code of ['1004', '162D', '11BE', '11F1', '1717', '11A3', '1460', '10C2', '1291', '115C']) expect(stateOf(`DID:${code}`)).toBe('rejected');
  });

  it('every reference signal is in the other catalogs, not another candidate', () => {
    const own = new Set(confirmedCandidates());
    for (const c of loadVagCandidates().values()) {
      if (c.state !== 'confirmed') continue;
      const reference = catalogIndex().get(c.evidence.ref) as SensorDefinition;
      expect(reference).toBeDefined();
      expect(own.has(reference)).toBe(false);
    }
  });

  it('only confirmed codes are sensors and are probed by discovery (AC4)', () => {
    const units = unitCatalogDids();
    for (const [key, c] of loadVagCandidates()) {
      const probed = c.ecu ? (units[c.ecu] ?? []) : engineCatalogDids();
      expect(catalogIndex().has(key)).toBe(c.state === 'confirmed');
      expect(probed.includes(parseInt(c.code, 16))).toBe(c.state === 'confirmed');
    }
  });

  it.each(confirmedCandidates().map((d) => [d.code, d] as const))('%s has a usable formula and scale', (_code, d) => {
    expect(d.source).toBe('obdb_vag');
    expect(() => toOdxFormula(d)).not.toThrow();
    if (d.display) {
      expect(d.display.min).toBeGreaterThanOrEqual(d.min as number);
      expect(d.display.max).toBeLessThanOrEqual(d.max as number);
    }
  });

  it('confirmed values: invented bytes through the normal decoder', () => {
    const value = (key: string, bytes: number[]): number => {
      const formula = toOdxFormula(catalogIndex().get(key) as SensorDefinition);
      return formulaStrategies.BYTES_LINEAR(formula as never, Buffer.from(bytes));
    };
    expect(value('DID:1124', [0x0f, 0xa0])).toBeCloseTo(1000);
    expect(value('DID:159F', [0x4e, 0x20])).toBeCloseTo(10);
    expect(value('DID:15B7', [0x0e, 0x43])).toBeCloseTo(92);
    expect(value('DID:15C0', [0x64])).toBeCloseTo(27);
    expect(value('DID:220C@714', [0x8c])).toBeCloseTo(20);
    expect(value('DID:22B8@714', [0x00, 0x01, 0x86, 0xa0])).toBeCloseTo(100);
  });
});

describe('decodeCandidate (AC2)', () => {
  const decode = (d: Partial<BytesLinearDecode>, hex: string, range: Partial<ProbableCandidate> = {}): number | null =>
    decodeCandidate({ decode: { type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 1, offset: 0, ...d }, min: -1e10, max: 1e10, ...range }, hex);

  it('unsigned of 1, 2 and 4 bytes', () => {
    expect(decode({ mul: 0.75, offset: -48 }, '64')).toBe(27);
    expect(decode({ bytes: 2, div: 10 }, '0102')).toBeCloseTo(25.8);
    expect(decode({ bytes: 4 }, 'FFFFFFFF')).toBe(4294967295);
  });

  it('signed of 1, 2 and 4 bytes', () => {
    expect(decode({ signed: true }, '80')).toBe(-128);
    expect(decode({ signed: true }, '7F')).toBe(127);
    expect(decode({ bytes: 2, signed: true, div: 10 }, 'FFFF')).toBeCloseTo(-0.1);
    expect(decode({ bytes: 4, signed: true }, 'FFFFFFFE')).toBe(-2);
  });

  it('fewer or more bytes than the formula: no value', () => {
    expect(decode({ bytes: 2 }, '10')).toBeNull();
    expect(decode({ bytes: 2 }, '000010')).toBeNull();
    expect(decode({ bytes: 1 }, '')).toBeNull();
  });

  it('outside the range of the formula: no value', () => {
    expect(decode({}, '65', { min: 0, max: 100 })).toBeNull();
    expect(decode({}, '64', { min: 0, max: 100 })).toBe(100);
  });
});
