import {
  DISPLAY_META,
  MAX_WIDGETS,
  STORAGE_KEY,
  DEFAULT_PINNED,
  getDisplayMeta,
  loadPinned,
  savePinned,
} from '../../public/js/sensor_display_catalog.js';

describe('DISPLAY_META (SPEC 0019 §1, RF1)', () => {
  it('has exactly the 3 real DIDs with the documented vizKind mapping', () => {
    expect(Object.keys(DISPLAY_META)).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
    expect(DISPLAY_META.IDE00193.vizKind).toBe('gauge');
    expect(DISPLAY_META.IDE00201.vizKind).toBe('line');
    expect(DISPLAY_META.IDE00202.vizKind).toBe('boolean');
  });

  it('IDE00193 (gauge) has max=30 and 3 ascending thresholds ok/warn/danger', () => {
    expect(DISPLAY_META.IDE00193.max).toBe(30);
    expect(DISPLAY_META.IDE00193.thresholds).toEqual([
      { limit: 18, state: 'ok', text: 'Normal' },
      { limit: 25, state: 'warn', text: 'Elevada' },
      { state: 'danger', text: 'Crítica' },
    ]);
  });

  it('line/boolean entries have max=null and thresholds=null', () => {
    expect(DISPLAY_META.IDE00201.max).toBeNull();
    expect(DISPLAY_META.IDE00201.thresholds).toBeNull();
    expect(DISPLAY_META.IDE00202.max).toBeNull();
    expect(DISPLAY_META.IDE00202.thresholds).toBeNull();
  });

  it('is deeply frozen (defensive against accidental mutation)', () => {
    expect(Object.isFrozen(DISPLAY_META)).toBe(true);
    expect(Object.isFrozen(DISPLAY_META.IDE00193)).toBe(true);
    expect(Object.isFrozen(DISPLAY_META.IDE00193.thresholds)).toBe(true);
  });
});

describe('constants (SPEC 0019 §1)', () => {
  it('MAX_WIDGETS is 3', () => {
    expect(MAX_WIDGETS).toBe(3);
  });

  it('STORAGE_KEY carries the project prefix', () => {
    expect(STORAGE_KEY).toBe('deepdeepcar:telemetryWidgets');
  });

  it('DEFAULT_PINNED is the 3 real DIDs in catalog order', () => {
    expect(DEFAULT_PINNED).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
  });
});

describe('getDisplayMeta (SPEC 0019 §1)', () => {
  it('merges gauge display meta with domain fields from sensor_catalog.js (IDE00193)', () => {
    const meta = getDisplayMeta('IDE00193')!;
    expect(meta.did).toBe('IDE00193');
    expect(meta.name).toBe('Presión Refrigerante HVAC');
    expect(meta.unit).toBe('bar');
    expect(meta.kind).toBe('LINEAR');
    expect(meta.vizKind).toBe('gauge');
    expect(meta.category).toBe('Climatización');
    expect(meta.max).toBe(30);
    expect(meta.thresholds).toHaveLength(3);
  });

  it('merges line display meta with domain fields (IDE00201)', () => {
    const meta = getDisplayMeta('IDE00201')!;
    expect(meta.name).toBe('Corriente N280 Compresor');
    expect(meta.unit).toBe('mA');
    expect(meta.kind).toBe('LINEAR');
    expect(meta.vizKind).toBe('line');
  });

  it('merges boolean display meta with domain fields (IDE00202)', () => {
    const meta = getDisplayMeta('IDE00202');
    expect(meta).toEqual({
      did: 'IDE00202',
      name: 'Estado Activación Compresor',
      unit: 'boolean',
      kind: 'BITFIELD',
      category: 'Climatización',
      vizKind: 'boolean',
      decimals: 0,
      max: null,
      thresholds: null,
    });
  });

  it('returns undefined for a DID that exists in neither catalog', () => {
    expect(getDisplayMeta('IDE00000')).toBeUndefined();
  });
});

describe('loadPinned (SPEC 0019 CA1)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('empty localStorage -> default (the 3 real DIDs)', () => {
    expect(loadPinned()).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
  });

  it('filters out a DID that no longer exists in the catalog, keeping the valid one', () => {
    localStorage.setItem(STORAGE_KEY, '["IDE00193","IDE99999"]');
    expect(loadPinned()).toEqual(['IDE00193']);
  });

  it('falls back to default when every stored DID is invalid', () => {
    localStorage.setItem(STORAGE_KEY, '["IDE99999"]');
    expect(loadPinned()).toEqual(DEFAULT_PINNED.slice());
  });

  it('falls back to default on unparsable JSON, without throwing', () => {
    localStorage.setItem(STORAGE_KEY, 'no-json{');
    expect(() => loadPinned()).not.toThrow();
    expect(loadPinned()).toEqual(DEFAULT_PINNED.slice());
  });

  it('slices to MAX_WIDGETS when the stored array is longer, keeping order', () => {
    localStorage.setItem(STORAGE_KEY, '["IDE00193","IDE00201","IDE00202","IDE00193"]');
    const result = loadPinned();
    expect(result).toHaveLength(3);
    expect(result).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
  });

  it('falls back to default when getItem throws (localStorage disabled), without throwing', () => {
    const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('disabled');
    });
    expect(() => loadPinned()).not.toThrow();
    expect(loadPinned()).toEqual(DEFAULT_PINNED.slice());
    spy.mockRestore();
  });

  it('does not mutate DEFAULT_PINNED across calls', () => {
    const a = loadPinned();
    a.push('MUTATED');
    expect(DEFAULT_PINNED).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
    expect(loadPinned()).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
  });
});

describe('savePinned (SPEC 0019 CA5 persistence)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists as JSON, readable back via loadPinned (round-trip)', () => {
    savePinned(['IDE00201']);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('["IDE00201"]');
    expect(loadPinned()).toEqual(['IDE00201']);
  });

  it('round-trips a full re-order of the 3 DIDs (CA5: Modificar changes a slot and persists)', () => {
    savePinned(['IDE00202', 'IDE00193', 'IDE00201']);
    expect(loadPinned()).toEqual(['IDE00202', 'IDE00193', 'IDE00201']);
  });

  it('never throws even if localStorage.setItem throws', () => {
    const spy = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => savePinned(['IDE00193'])).not.toThrow();
    spy.mockRestore();
  });
});
