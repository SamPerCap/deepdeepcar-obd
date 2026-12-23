import { loadObdbCatalog, loadStandardCatalog, loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { confirmedCandidates } from '@/infrastructure/vag_candidate_loader';
import { obdStandardEntrySchema } from '@/infrastructure/sensor_catalog_schema';
import { definitionKey, type SensorDefinition } from '@/core/value_objects/sensor_definition';
import obdStandardCatalogJson from '@/infrastructure/obd_standard_catalog.json';

/**
 * SPEC 0068 RF5: how each catalog entry is drawn. A bit field or an enum is never a dial or a
 * chart, and a dial or chart never ends at the byte encoding limit unless the reason is written here.
 */

const ALL: readonly SensorDefinition[] = [...loadStandardCatalog(), ...loadVagCatalog(), ...loadObdbCatalog(), ...confirmedCandidates()];

/** Units that name a code, not a quantity. */
const NON_NUMERIC_UNITS = ['flag', 'enum', 'estado', 'marcha', 'boolean'];

/** Bare encoding limits: 1, 2, 3 and 4 unsigned bytes. */
const BARE_LIMITS = [255, 65535, 2 ** 24 - 1, 2 ** 32 - 1];

/** Explicit allow-list: an encoding-limit max kept on purpose, with the reason. */
const ENCODING_LIMIT_ALLOWED: Readonly<Record<string, string>> = {
  'DID:11BA': 'Oil level (cm): OBDb gives only the formula, the sensor span is undocumented',
  'DID:15A4': 'Static oil level (mm): OBDb gives only the formula, the sensor span is undocumented'
};

/** Decoded value of the largest raw the decode can carry. */
function decodedLimit(def: SensorDefinition): number {
  const d = def.decode;
  if (d.type === 'BYTES_LINEAR') {
    const raw = d.signed ? 2 ** (8 * d.bytes - 1) - 1 : 2 ** (8 * d.bytes) - 1;
    return (raw * d.mul) / d.div + d.offset;
  }
  if (d.type === 'LINEAR') return 255 * d.scale + d.offset;
  return 1;
}

function isEncodingLimit(def: SensorDefinition, max: number): boolean {
  if (BARE_LIMITS.includes(max)) return true;
  const limit = decodedLimit(def);
  return Math.abs(limit - max) <= Math.max(0.01 * Math.abs(limit), 0.01);
}

const charted = ALL.filter((d) => d.vizKind === 'gauge' || d.vizKind === 'line');

describe('catalog visualization (SPEC 0068 RF5)', () => {
  it.each(charted.map((d) => [definitionKey(d), d] as const))('%s: a gauge/line has a numeric unit', (_key, d) => {
    expect(NON_NUMERIC_UNITS).not.toContain(d.unit);
  });

  it.each(charted.map((d) => [definitionKey(d), d] as const))('%s: display max is not an encoding limit', (key, d) => {
    const max = d.display?.max ?? d.max;
    expect(max).toBeDefined();
    const percentFullScale = d.unit === '%' && max === 100;
    if (percentFullScale || key in ENCODING_LIMIT_ALLOWED) return;
    expect(isEncodingLimit(d, max as number)).toBe(false);
  });

  it('every allow-listed entry still exists and still needs it', () => {
    for (const key of Object.keys(ENCODING_LIMIT_ALLOWED)) {
      const d = ALL.find((x) => definitionKey(x) === key);
      expect(d).toBeDefined();
      expect(d?.display).toBeUndefined();
    }
  });

  it('every display range lies inside the decode range and says where it comes from', () => {
    for (const d of ALL.filter((x) => x.display)) {
      const r = d.display as NonNullable<SensorDefinition['display']>;
      expect(r.min).toBeLessThan(r.max);
      expect(r.min).toBeGreaterThanOrEqual(d.min as number);
      expect(r.max).toBeLessThanOrEqual(d.max as number);
      expect(r.basis.length).toBeGreaterThanOrEqual(10);
    }
  });

  it('the user-reported cases are fixed', () => {
    const kind = (ref: string): string | undefined => ALL.find((d) => definitionKey(d) === ref)?.vizKind;
    for (const ref of ['PID:12', 'PID:13', 'PID:1D', 'PID:1E', 'PID:41']) expect(kind(ref)).toBe('bits');
    for (const ref of ['PID:1C', 'PID:51', 'DID:14CB', 'DID:482B@746']) expect(kind(ref)).toBe('state');
    for (const ref of ['PID:1F', 'PID:21', 'PID:30', 'PID:31', 'PID:4D', 'PID:4E', 'DID:10E0', 'DID:2203@714', 'DID:2353@715']) {
      expect(kind(ref)).toBe('value');
    }
    const display = (ref: string): SensorDefinition['display'] => ALL.find((d) => definitionKey(d) === ref)?.display;
    expect(display('PID:0D')).toMatchObject({ min: 0, max: 220 });
    expect(display('PID:33')).toMatchObject({ min: 70, max: 110 });
    expect(display('PID:0B')).toMatchObject({ min: 0, max: 250 });
  });
});

describe('catalog schema: viz extras (SPEC 0068 RF2/RF4)', () => {
  const base = (obdStandardCatalogJson as unknown[]).find((e) => (e as { code: string }).code === '0D') as Record<string, unknown>;

  it('accepts the shipped entry', () => {
    expect(obdStandardEntrySchema.safeParse(base).success).toBe(true);
  });
  it('rejects a states table on a gauge', () => {
    const bad = { ...base, states: { basis: 'SAE J1979 table', labels: { '0': 'N' } } };
    expect(obdStandardEntrySchema.safeParse(bad).success).toBe(false);
  });
  it('rejects a display range outside the decode range', () => {
    const bad = { ...base, display: { min: 0, max: 300, basis: 'Top speed of the car' } };
    expect(obdStandardEntrySchema.safeParse(bad).success).toBe(false);
  });
  it('rejects a display range on a non-chart kind', () => {
    const bad = { ...base, vizKind: 'value' };
    expect(obdStandardEntrySchema.safeParse(bad).success).toBe(false);
  });
  it('rejects a bit above 31', () => {
    const bad = { ...base, vizKind: 'bits', display: undefined, bits: { basis: 'SAE J1979 table', flags: [{ bit: 32, label: 'x' }] } };
    expect(obdStandardEntrySchema.safeParse(bad).success).toBe(false);
  });
});
