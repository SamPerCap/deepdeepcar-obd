import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import type { ExplorerItem, ReadSlot } from '@/lib/explorer_view';
import {
  collapseSections,
  countSensors,
  filterSensors,
  groupSensors,
  isSensorsFilter,
  COUNTER_FILTERS,
  SENSORS_FILTER_LABELS,
  UNIDENTIFIED_GROUP
} from '@/lib/sensors_view';

/** Partial definition: only the fields this module reads (robust to new required catalog fields). */
function def(category: string, source: SensorDefinition['source'] = 'obd_standard'): SensorDefinition {
  return { category, source } as SensorDefinition;
}

function item(
  key: string,
  opts: { support?: ExplorerItem['support']; nrc?: number; definition?: SensorDefinition; ecu?: string; name?: string } = {}
): ExplorerItem {
  const [kind, rest] = key.split(':') as ['PID' | 'DID', string];
  const [code, ecu] = rest.split('@');
  const ecuAddress = opts.ecu ?? ecu ?? '7E0';
  const definition = opts.definition;
  return {
    key,
    kind,
    code,
    ecuAddress,
    ecuName: ecuAddress === '7E0' ? 'Motor' : ecuAddress === '7E1' ? 'Cambio' : `Centralita ${ecuAddress}`,
    support: opts.support ?? 'SUPPORTED',
    nrc: opts.nrc,
    definition,
    origin: definition ? (definition.source === 'obd_standard' ? 'sae' : 'oem') : 'unknown',
    label: `${kind} ${code}`,
    name: opts.name ?? (definition ? `Sensor ${code}` : 'Dato sin identificar'),
    description: '',
    sampleBytes: []
  };
}

const okSlot = (value: number): ReadSlot => ({
  ok: true,
  at: 1000,
  dto: { value, unit: '', withinRange: true } as unknown as SensorReadingResponseDTO
});

const RPM = item('PID:0C', { definition: def('Motor') });
const COOLANT = item('PID:05', { definition: def('Motor') });
const MAF = item('PID:10', { definition: def('Admisión') });
const RAW = item('PID:A6'); // supported, not in catalog
const NOT_SUPP = item('PID:22', { support: 'NOT_SUPPORTED', definition: def('Combustible') });
const LOCKED = item('DID:0020', { support: 'LOCKED', nrc: 0x33 });
const SESSION = item('DID:0010', { support: 'NEGATIVE', nrc: 0x7f });
const REJECTED = item('DID:0031', { support: 'NEGATIVE', nrc: 0x31 });
const GEARBOX = item('DID:0030@7E1');
const OTHER = item('DID:0040@7E3');
const HVAC = item('DID:0093', { definition: def('Climatización', 'vag_curated') });

const ALL = [RPM, COOLANT, MAF, RAW, NOT_SUPP, LOCKED, SESSION, REJECTED, GEARBOX, OTHER, HVAC];

describe('countSensors', () => {
  it('counts available / protected / not compatible from the discovery when nothing was read', () => {
    const c = countSensors(ALL, {});
    expect(c).toEqual({ total: 11, available: 7, protected: 2, notCompatible: 2, unidentified: 6 });
  });

  it('agrees with deriveState: a live «unsupported» answer moves a code to not compatible', () => {
    const c = countSensors(ALL, { 'PID:0C': { ok: false, unsupported: true, at: 1 } });
    expect(c.available).toBe(6);
    expect(c.notCompatible).toBe(3);
  });

  it('unidentified overlaps the state buckets: it is «no catalog definition» in any state', () => {
    const c = countSensors([RAW, LOCKED, REJECTED], {});
    expect(c.unidentified).toBe(3);
    expect(c.available + c.protected + c.notCompatible).toBe(3);
  });

  it('empty list → all zero', () => {
    expect(countSensors([], {})).toEqual({ total: 0, available: 0, protected: 0, notCompatible: 0, unidentified: 0 });
  });
});

describe('filterSensors', () => {
  const none = new Set<string>();
  const keys = (list: readonly ExplorerItem[]): string[] => list.map((i) => i.key);

  it('each counter filter returns exactly the items its counter counts', () => {
    const slots = { 'PID:0C': okSlot(800) };
    const c = countSensors(ALL, slots);
    const expected = { available: c.available, protected: c.protected, not_compatible: c.notCompatible, unidentified: c.unidentified };
    for (const f of COUNTER_FILTERS) {
      expect(filterSensors(ALL, slots, { query: '', filter: f, favorites: none })).toHaveLength(expected[f]);
    }
  });

  it('protected keeps LOCKED and session NRCs, not a plain rejection', () => {
    expect(keys(filterSensors(ALL, {}, { query: '', filter: 'protected', favorites: none }))).toEqual(['DID:0020', 'DID:0010']);
  });

  it('favourites, origin filters and search combine', () => {
    const favorites = new Set(['PID:0C', 'DID:0093', 'DID:0030@7E1']);
    expect(keys(filterSensors(ALL, {}, { query: '', filter: 'favorites', favorites }))).toEqual(['PID:0C', 'DID:0030@7E1', 'DID:0093']);
    expect(keys(filterSensors(ALL, {}, { query: '', filter: 'oem', favorites: none }))).toEqual(['DID:0093']);
    expect(keys(filterSensors(ALL, {}, { query: '0c', filter: 'all', favorites: none }))).toEqual(['PID:0C']);
    expect(keys(filterSensors(ALL, {}, { query: '0c', filter: 'protected', favorites: none }))).toEqual([]);
  });
});

describe('groupSensors', () => {
  it('by category keeps first-appearance order and puts unidentified last, with counts', () => {
    const sections = groupSensors(ALL, 'category');
    expect(sections.map((s) => [s.title, s.data.length])).toEqual([
      ['Motor', 2],
      ['Admisión', 1],
      ['Combustible', 1],
      ['Climatización', 1],
      [UNIDENTIFIED_GROUP, 6]
    ]);
  });

  it('by ECU puts the engine first and the rest by address, items in input order', () => {
    const sections = groupSensors([OTHER, GEARBOX, RPM, RAW], 'ecu');
    expect(sections.map((s) => s.title)).toEqual(['Motor', 'Cambio', 'Centralita 7E3']);
    expect(sections[0].data.map((i) => i.key)).toEqual(['PID:0C', 'PID:A6']);
  });

  it('section keys are unique and stable; every item lands in exactly one section', () => {
    for (const g of ['category', 'ecu'] as const) {
      const sections = groupSensors(ALL, g);
      expect(new Set(sections.map((s) => s.key)).size).toBe(sections.length);
      expect(sections.flatMap((s) => s.data)).toHaveLength(ALL.length);
    }
  });

  it('empty → no sections', () => {
    expect(groupSensors([], 'category')).toEqual([]);
  });
});

describe('isSensorsFilter / labels', () => {
  it('accepts every labelled filter and rejects anything else (route params are untyped at runtime)', () => {
    for (const f of Object.keys(SENSORS_FILTER_LABELS)) expect(isSensorsFilter(f)).toBe(true);
    expect(isSensorsFilter('nope')).toBe(false);
    expect(isSensorsFilter(undefined)).toBe(false);
  });

  it('labels are Spanish words', () => {
    expect(SENSORS_FILTER_LABELS.available).toBe('Disponibles');
    expect(SENSORS_FILTER_LABELS.unidentified).toBe('Sin identificar');
  });
});

describe('collapseSections (SPEC 0073)', () => {
  it('a collapsed section keeps its header and total but no rows', () => {
    const sections = groupSensors(ALL, 'ecu');
    const out = collapseSections(sections, new Set([sections[0].key]), '');
    expect(out[0]).toMatchObject({ collapsed: true, total: sections[0].data.length, data: [] });
    expect(out[1].data).toEqual(sections[1].data);
    expect(out[1].collapsed).toBe(false);
  });

  it('a search ignores the collapse so matches stay visible', () => {
    const sections = groupSensors(ALL, 'ecu');
    const out = collapseSections(sections, new Set(sections.map((s) => s.key)), 'rpm');
    expect(out.every((s) => !s.collapsed && s.data.length === s.total)).toBe(true);
  });
});
