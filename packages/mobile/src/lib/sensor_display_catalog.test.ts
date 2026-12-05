/**
 * SPEC 0026 (§6) — sensor_display_catalog.ts: presentation metadata layered
 * over sensor_catalog.ts's domain entries (SRP; sensor_catalog.ts and its own
 * test are untouched per contract §0 — "sensor_catalog.test.ts is NOT touched").
 * Covers CA2-adj (getDisplayMeta for the 3 DIDs), CA7 (filterByCategory,
 * pure), pinButtonState, and normalizePinned.
 *
 * SPEC 0034 (contract §8.3) — generalizes `getDisplayMeta` to the WHOLE 0032 catalog
 * via canonical refs ('PID:0C'/'DID:0093'), adds `migrateStoredPin`
 * (RF4/CA4) and `defaultPinnedRefs` (RF4). The legacy cases by odxId
 * ('IDE00193'…) are kept verbatim — the legacy resolution is still alive
 * (§5.2 `definitionForRef`).
 */
import {
  DISPLAY_META,
  MAX_WIDGETS,
  DEFAULT_PINNED,
  ALL_CATEGORY,
  getDisplayMeta,
  listCategories,
  filterByCategory,
  pinButtonState,
  PIN_LABELS,
  normalizePinned,
  migrateStoredPin,
  sanitizePinned,
  defaultPinnedRefs,
  dropRejectedPins,
  readingTraffic,
  bandsFor,
  bandsToGaugeThresholds
} from './sensor_display_catalog';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';
import { voltageBands } from '@/core/value_objects/threshold_bands';
import type { IdentifiedKnownSensor, UnidentifiedSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} is not in catalog 0032`);
  return {
    kind,
    code,
    ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: 0,
    sampleBytes: [],
    identified: true,
    definition
  };
}

function unknownFixture(kind: CodeKind, code: string, sampleBytes: number[]): UnidentifiedSensor {
  return {
    kind,
    code,
    ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: sampleBytes.length,
    sampleBytes,
    identified: false
  };
}

const ALL_DIDS = ['IDE00193', 'IDE00201', 'IDE00202'];

describe('getDisplayMeta', () => {
  it('resolves IDE00193 as gauge/Climatización, merged with its domain entry', () => {
    const meta = getDisplayMeta('IDE00193');

    expect(meta?.vizKind).toBe('gauge');
    expect(meta?.category).toBe('Climatización');
    expect(meta?.did).toBe('IDE00193');
    expect(meta?.name).toBeDefined();
    expect(meta?.unit).toBe('bar');
  });

  it('resolves IDE00201 as line', () => {
    expect(getDisplayMeta('IDE00201')?.vizKind).toBe('line');
  });

  it('resolves IDE00202 as boolean', () => {
    expect(getDisplayMeta('IDE00202')?.vizKind).toBe('boolean');
  });

  it('returns undefined for a DID with no display metadata or no catalog entry', () => {
    expect(getDisplayMeta('IDE99999')).toBeUndefined();
  });

  describe('canonical refs (SPEC 0034)', () => {
    it('resolves DID:0093 like IDE00193 but with did = the input ref', () => {
      const meta = getDisplayMeta('DID:0093');

      expect(meta?.did).toBe('DID:0093');
      expect(meta?.name).toBe('Presión del refrigerante del aire acondicionado');
      expect(meta?.vizKind).toBe('gauge');
      expect(meta?.gaugeMax).toBe(30);
      expect(meta?.thresholds).toHaveLength(3);
      expect(meta?.category).toBe('Climatización');
    });

    it('resolves a standard PID of the 0032 catalog', () => {
      const meta = getDisplayMeta('PID:0C');

      expect(meta).toMatchObject({
        did: 'PID:0C',
        name: 'Régimen del motor',
        unit: 'rpm',
        kind: 'LINEAR',
        vizKind: 'gauge',
        min: 0,
        max: 16383.75,
        decimals: 0,
        gaugeMax: null,
        category: 'Motor'
      });
      expect(meta?.bands).toEqual({ warnHigh: 6000, dangerHigh: 7000 });
    });

    it('returns undefined for refs outside the catalog', () => {
      expect(getDisplayMeta('DID:ABCD')).toBeUndefined();
      expect(getDisplayMeta('PID:ZZ')).toBeUndefined();
    });
  });
});

describe('listCategories', () => {
  it('prefixes ALL_CATEGORY and lists categories in order of first appearance', () => {
    expect(listCategories(ALL_DIDS)).toEqual([ALL_CATEGORY, 'Climatización']);
  });

  it('does not duplicate a category seen more than once', () => {
    expect(listCategories(['IDE00193', 'IDE00201'])).toEqual([ALL_CATEGORY, 'Climatización']);
  });

  it('derives categories from mixed canonical refs', () => {
    expect(listCategories(['PID:0C', 'PID:0D', 'DID:0093'])).toEqual([ALL_CATEGORY, 'Motor', 'Vehículo', 'Climatización']);
  });
});

describe('filterByCategory (CA7, pure)', () => {
  it('ALL_CATEGORY returns every DID unchanged', () => {
    expect(filterByCategory(ALL_DIDS, ALL_CATEGORY)).toEqual(ALL_DIDS);
  });

  it('a matching category keeps only DIDs in that category', () => {
    expect(filterByCategory(ALL_DIDS, 'Climatización')).toEqual(ALL_DIDS);
  });

  it('a non-matching category excludes all DIDs', () => {
    expect(filterByCategory(ALL_DIDS, 'Motor')).toEqual([]);
  });

  it('filters canonical refs by category', () => {
    expect(filterByCategory(['PID:0C', 'PID:0D'], 'Motor')).toEqual(['PID:0C']);
  });
});

describe('pinButtonState', () => {
  it('is "pinned" when the DID is already in the pinned list', () => {
    expect(pinButtonState('IDE00193', ['IDE00193'])).toBe('pinned');
  });

  it('is "available" when under MAX_WIDGETS and not pinned', () => {
    expect(pinButtonState('IDE00201', ['IDE00193'])).toBe('available');
  });

  it('is "limit" when MAX_WIDGETS is already reached and the DID is not pinned', () => {
    expect(pinButtonState('IDE00202', ['IDE00193', 'IDE00201', 'X'])).toBe('limit');
  });

  it('PIN_LABELS covers all 3 states with a non-empty label', () => {
    expect(PIN_LABELS.pinned.length).toBeGreaterThan(0);
    expect(PIN_LABELS.available.length).toBeGreaterThan(0);
    expect(PIN_LABELS.limit.length).toBeGreaterThan(0);
  });
});

describe('migrateStoredPin (RF4/CA4)', () => {
  it('maps a legacy odxId to its canonical ref', () => {
    expect(migrateStoredPin('IDE00193')).toBe('DID:0093');
    expect(migrateStoredPin('IDE00201')).toBe('DID:0001');
    expect(migrateStoredPin('IDE00202')).toBe('DID:0002');
  });

  it('lets a canonical ref through unchanged', () => {
    expect(migrateStoredPin('PID:0C')).toBe('PID:0C');
  });

  it('returns an unknown string unchanged', () => {
    expect(migrateStoredPin('BOGUS')).toBe('BOGUS');
  });
});

describe('normalizePinned', () => {
  it('filters out DIDs without DISPLAY_META', () => {
    expect(normalizePinned(['IDE00193', 'BOGUS'])).toEqual(['DID:0093']);
  });

  it('collapses the same sensor in legacy and canonical format (post-migration dedupe)', () => {
    expect(normalizePinned(['IDE00193', 'DID:0093', 'IDE00201'])).toEqual(['DID:0093', 'DID:0001']);
  });

  it('caps the result to MAX_WIDGETS', () => {
    expect(normalizePinned(['IDE00193', 'IDE00201', 'IDE00202', 'PID:0C'])).toHaveLength(MAX_WIDGETS);
  });

  it('falls back to DEFAULT_PINNED when the input normalizes to empty', () => {
    expect(normalizePinned([])).toEqual([...DEFAULT_PINNED]);
    expect(normalizePinned(['BOGUS'])).toEqual([...DEFAULT_PINNED]);
  });
});

describe('sanitizePinned', () => {
  it('no fallback: a list without valid refs stays empty', () => {
    expect(sanitizePinned(['BOGUS'])).toEqual([]);
  });
});

describe('defaultPinnedRefs (RF4)', () => {
  it('takes the first MAX_WIDGETS identified, preserving the order and discarding the unidentified', () => {
    const sensors = [identifiedFixture('PID', '0C'), unknownFixture('PID', 'AB', [0x01]), identifiedFixture('PID', '0D')];

    expect(defaultPinnedRefs(sensors)).toEqual(['PID:0C', 'PID:0D']);
  });

  it('caps to MAX_WIDGETS when there are more than 3 identified', () => {
    const sensors = [
      identifiedFixture('PID', '0C'),
      identifiedFixture('PID', '0D'),
      identifiedFixture('DID', '0093'),
      identifiedFixture('DID', '0001')
    ];

    expect(defaultPinnedRefs(sensors)).toHaveLength(MAX_WIDGETS);
  });

  it('puts the essentials this car has first (RPM, coolant, voltage...), then the rest in discovery order', () => {
    const sensors = [identifiedFixture('PID', '04'), identifiedFixture('DID', '11BD'), identifiedFixture('PID', '42'), identifiedFixture('PID', '0C')];

    expect(defaultPinnedRefs(sensors)).toEqual(['PID:0C', 'PID:42', 'PID:04']);
  });

  it('without identified sensors falls back to DEFAULT_PINNED (essential PIDs)', () => {
    expect(defaultPinnedRefs([])).toEqual([...DEFAULT_PINNED]);
  });
});

describe('dropRejectedPins', () => {
  it('removes rejected refs and keeps the order of the rest', () => {
    expect(dropRejectedPins(['DID:0093', 'PID:0C', 'DID:0001', 'PID:05'], new Set(['DID:0093', 'DID:0001']))).toEqual([
      'PID:0C',
      'PID:05'
    ]);
  });

  it('nothing rejected → unchanged', () => {
    expect(dropRejectedPins(['PID:0C'], new Set())).toEqual(['PID:0C']);
  });
});

describe('DISPLAY_META / MAX_WIDGETS / DEFAULT_PINNED constants', () => {
  it('MAX_WIDGETS is 3 (matches the catalog size today)', () => {
    expect(MAX_WIDGETS).toBe(3);
  });

  it('DEFAULT_PINNED is the first essential standard PIDs (the VAG HVAC DIDs are rejected by the real engine ECU)', () => {
    expect([...DEFAULT_PINNED]).toEqual(['PID:0C', 'PID:05', 'PID:42']);
  });

  it('DISPLAY_META has an entry for every catalog DID', () => {
    for (const did of ALL_DIDS) {
      expect(DISPLAY_META[did]).toBeDefined();
    }
  });

  describe('catalog thresholds (UI step 8 leftovers)', () => {
    it('PID:05 at 108 °C → red (Problema); at 90 °C → green', () => {
      const meta = getDisplayMeta('PID:05');
      expect(readingTraffic(meta, 108)).toBe('red');
      expect(readingTraffic(meta, 90)).toBe('green');
    });

    it('PID without thresholds → grey (No disponible), never green', () => {
      const meta = getDisplayMeta('PID:0D');
      expect(meta?.bands).toBeNull();
      expect(meta?.thresholds).toBeNull();
      expect(readingTraffic(meta, 50)).toBe('grey');
      expect(readingTraffic(undefined, 50)).toBe('grey');
      expect(readingTraffic(getDisplayMeta('PID:05'), null)).toBe('grey');
    });

    it('PID:42 follows the chosen voltage profile (P1-5)', () => {
      const def = catalogIndex().get('PID:42')!;
      expect(bandsFor(def, VOLTAGE_PROFILES.conventional)).toEqual(voltageBands(VOLTAGE_PROFILES.conventional));
      expect(bandsFor(def, VOLTAGE_PROFILES.smart_alternator)).toEqual(voltageBands(VOLTAGE_PROFILES.smart_alternator));
    });

    it('trims ±10/±20 in the four PIDs 06-09', () => {
      for (const code of ['06', '07', '08', '09']) {
        expect(getDisplayMeta(`PID:${code}`)?.bands).toEqual({ dangerLow: -20, warnLow: -10, warnHigh: 10, dangerHigh: 20 });
      }
    });

    it('bands → sorted gauge zones, with the zone state equal to that of classifyBands', () => {
      const z = bandsToGaugeThresholds({ dangerLow: -20, warnLow: -10, warnHigh: 10, dangerHigh: 20 });
      expect(z?.map((t) => t.state)).toEqual(['danger', 'warn', 'ok', 'warn', 'danger']);
      expect(bandsToGaugeThresholds({ warnHigh: 105, dangerHigh: 108 })?.map((t) => t.limit)).toEqual([105, 108, undefined]);
      expect(bandsToGaugeThresholds(null)).toBeNull();
    });

    it('every catalog entry with thresholds carries a criterion (basis)', () => {
      for (const def of catalogIndex().values()) {
        if (def.thresholds) expect(def.thresholds.basis.length).toBeGreaterThan(10);
      }
    });
  });
});
