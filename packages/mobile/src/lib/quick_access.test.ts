import { HOME_HEALTH_REFS } from '@/lib/home_summary';
import { MAX_WIDGETS } from '@/lib/sensor_display_catalog';
import {
  availablePresets,
  favoriteTileRefs,
  presetRefs,
  quickTileRefs,
  HOME_POLL_BUDGET,
  MAX_QUICK_TILES,
  QUICK_PRESETS
} from '@/lib/quick_access';

const preset = (id: string) => {
  const p = QUICK_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(id);
  return p;
};

describe('presets', () => {
  it('return only the codes the car offers, in preset order', () => {
    const car = ['PID:46', 'PID:0C', 'PID:05', 'PID:0F'];
    expect(presetRefs(preset('temperatures'), car)).toEqual(['PID:05', 'PID:0F', 'PID:46']);
  });

  it('«Consumo» shows the tank in litres when the car offers DID 14B4 (SPEC 0079 AC5)', () => {
    const ibiza = ['PID:0D', 'PID:04', 'PID:2F', 'DID:14B4'];
    expect(presetRefs(preset('consumption'), ibiza)).toEqual(['PID:0D', 'PID:04', 'DID:14B4']);
    expect(presetRefs(preset('consumption'), ['PID:0D', 'PID:04', 'PID:2F'])).toEqual(['PID:0D', 'PID:04', 'PID:2F']);
  });

  it('are capped at MAX_QUICK_TILES', () => {
    const car = QUICK_PRESETS.flatMap((p) => p.refs);
    for (const p of QUICK_PRESETS) expect(presetRefs(p, car).length).toBeLessThanOrEqual(MAX_QUICK_TILES);
  });

  it('a preset with no match on the car is hidden', () => {
    expect(availablePresets(['PID:42']).map((p) => p.id)).toEqual(['start_battery']);
    expect(availablePresets([])).toEqual([]);
  });

  it('every preset ref is a canonical engine PID present in the bundled catalog', () => {
    for (const p of QUICK_PRESETS) {
      expect(p.refs.length).toBeGreaterThan(0);
      for (const r of p.refs) {
        expect(r).toMatch(/^PID:[0-9A-F]{2}$/);
        expect(favoriteTileRefs([r])).toEqual([r]);
      }
    }
  });

  it('labels are Spanish', () => {
    expect(QUICK_PRESETS.map((p) => p.label)).toEqual(['Temperaturas', 'Consumo', 'Arranque y batería']);
  });
});

describe('favoriteTileRefs', () => {
  it('keeps engine codes with a catalog definition, in favourite order', () => {
    expect(favoriteTileRefs(['PID:05', 'PID:0C'])).toEqual(['PID:05', 'PID:0C']);
  });

  it('drops raw codes of other ECUs (no formula) and unidentified codes', () => {
    expect(favoriteTileRefs(['DID:0030@7E1', 'PID:A6', 'PID:0C'])).toEqual(['PID:0C']);
  });

  it('SPEC 0062: keeps a gateway unit code that has a catalog entry', () => {
    expect(favoriteTileRefs(['DID:1014@714', 'DID:1014', 'PID:0C'])).toEqual(['DID:1014@714', 'PID:0C']);
  });

  it('caps at MAX_QUICK_TILES', () => {
    expect(favoriteTileRefs(['PID:05', 'PID:0C', 'PID:0D', 'PID:10', 'PID:42'])).toHaveLength(MAX_QUICK_TILES);
  });
});

describe('quickTileRefs', () => {
  it('favourites selection → favourite tiles; preset selection → preset tiles on this car', () => {
    expect(quickTileRefs('favorites', ['PID:0C'], ['PID:05'])).toEqual(['PID:0C']);
    expect(quickTileRefs('temperatures', ['PID:0C'], ['PID:05'])).toEqual(['PID:05']);
  });
});

describe('Home polling budget', () => {
  it('health refs + pinned widgets + quick tiles fit the per-tick budget', () => {
    expect(Object.keys(HOME_HEALTH_REFS).length + MAX_WIDGETS + MAX_QUICK_TILES).toBeLessThanOrEqual(HOME_POLL_BUDGET);
  });
});
