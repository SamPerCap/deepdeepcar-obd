import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { matchesSearch, normalizeSearch, searchSensorRefs, sensorSearchFields } from '@/lib/sensor_search';

const def = (ref: string): SensorDefinition => {
  const d = catalogIndex().get(ref);
  if (!d) throw new Error(`missing ${ref}`);
  return d;
};
const hit = (ref: string, query: string): boolean => matchesSearch(sensorSearchFields(def(ref)), query);

describe('normalizeSearch', () => {
  it('lowercases and removes accents', () => {
    expect(normalizeSearch('Presión ÁÉÍÓÚ Ññ')).toBe('presion aeiou nn');
  });
});

describe('matchesSearch (SPEC 0068 RF1)', () => {
  it('empty or blank query matches everything', () => {
    expect(hit('PID:0C', '')).toBe(true);
    expect(hit('PID:0C', '   ')).toBe(true);
  });
  it('Spanish name ignoring case and accents', () => {
    expect(hit('PID:0B', 'presion')).toBe(true);
    expect(hit('PID:0B', 'PRESIÓN')).toBe(true);
    expect(hit('PID:0C', 'presion')).toBe(false);
  });
  it('English name', () => {
    expect(hit('PID:0C', 'engine rpm')).toBe(true);
  });
  it('code with or without prefix', () => {
    expect(hit('PID:0C', '0c')).toBe(true);
    expect(hit('PID:0C', 'pid 0C')).toBe(true);
    expect(hit('PID:0C', 'PID:0C')).toBe(true);
    expect(hit('DID:24FC', '24fc')).toBe(true);
    expect(hit('PID:0D', '24fc')).toBe(false);
  });
  it('unit', () => {
    expect(hit('PID:0D', 'km/h')).toBe(true);
    expect(hit('PID:0C', 'km/h')).toBe(false);
  });
  it('control-unit name', () => {
    expect(hit('DID:2203@714', 'cuadro')).toBe(true);
    expect(hit('DID:1800@713', 'abs')).toBe(true);
    expect(hit('PID:0C', 'motor')).toBe(true);
    expect(hit('PID:0C', 'cuadro')).toBe(false);
  });
  it('several words must all match (any order, any field)', () => {
    expect(hit('DID:2203@714', 'kilometraje cuadro')).toBe(true);
    expect(hit('DID:10E0', 'kilometraje cuadro')).toBe(false);
    expect(hit('DID:2203@714', 'cuadro km')).toBe(true);
  });
});

describe('searchSensorRefs', () => {
  it('keeps order and unknown refs only with an empty query', () => {
    const refs = ['PID:0C', 'PID:0D', 'DID:2203@714', 'PID:FF'];
    expect(searchSensorRefs(refs, '')).toEqual(refs);
    expect(searchSensorRefs(refs, 'velocidad')).toEqual(['PID:0D']);
    expect(searchSensorRefs(refs, 'zzz')).toEqual([]);
  });
});
