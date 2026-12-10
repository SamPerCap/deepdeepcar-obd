import { CLUSTER_FUEL_REF, ENGINE_FUEL_REF, FUEL_PERCENT_REF, fuelCompanion, fuelCrossCheckText, fuelLitresText, preferFuelLitres } from './fuel_crosscheck';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';

/** SPEC 0062 RF6: engine 14B4 and cluster 2206@714 side by side. */
describe('fuel cross-check', () => {
  it('pairs 14B4 with 2206@714 both ways and nothing else', () => {
    expect(fuelCompanion(ENGINE_FUEL_REF)).toBe(CLUSTER_FUEL_REF);
    expect(fuelCompanion(CLUSTER_FUEL_REF)).toBe(ENGINE_FUEL_REF);
    expect(fuelCompanion('DID:24FC')).toBeNull();
    expect(fuelCompanion('DID:2206')).toBeNull();
  });

  it('both refs exist in the catalog, in litres', () => {
    expect(catalogIndex().get(ENGINE_FUEL_REF)?.unit).toBe('L');
    expect(catalogIndex().get(CLUSTER_FUEL_REF)?.unit).toBe('L');
  });

  it('formats like the SPEC: «Motor: 21,4 L · Cuadro: 22 L»', () => {
    expect(fuelCrossCheckText(21.4, 22)).toBe('Motor: 21,4 L · Cuadro: 22 L');
    expect(fuelCrossCheckText(40, 39.6)).toBe('Motor: 40,0 L · Cuadro: 40 L');
  });

  it('needs both values', () => {
    expect(fuelCrossCheckText(null, 22)).toBeNull();
    expect(fuelCrossCheckText(21.4, undefined)).toBeNull();
    expect(fuelCrossCheckText(Number.NaN, 22)).toBeNull();
  });
});

describe('fuel in litres (SPEC 0079)', () => {
  it('the percent PID shows the engine litres as companion', () => {
    expect(fuelCompanion(FUEL_PERCENT_REF)).toBe(ENGINE_FUEL_REF);
    expect(catalogIndex().get(FUEL_PERCENT_REF)?.unit).toBe('%');
  });

  it('prefers 14B4 over 2F when the car offers it, keeping order and without duplicates (AC5)', () => {
    const refs = ['PID:0D', FUEL_PERCENT_REF, 'PID:04'];
    expect(preferFuelLitres(refs, new Set([ENGINE_FUEL_REF]))).toEqual(['PID:0D', ENGINE_FUEL_REF, 'PID:04']);
    expect(preferFuelLitres(refs, new Set(['PID:2F']))).toEqual(refs);
    expect(preferFuelLitres([FUEL_PERCENT_REF, ENGINE_FUEL_REF], new Set([ENGINE_FUEL_REF]))).toEqual([ENGINE_FUEL_REF]);
  });

  it('formats «En litros: 40,0 L» and needs a value', () => {
    expect(fuelLitresText(40)).toBe('En litros: 40,0 L');
    expect(fuelLitresText(13.25)).toBe('En litros: 13,3 L');
    expect(fuelLitresText(null)).toBeNull();
  });
});
