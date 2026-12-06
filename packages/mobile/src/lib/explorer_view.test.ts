import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import {
  buildExplorerItems,
  countItems,
  deriveState,
  filterItems,
  formulaText,
  matchesQuery,
  updateRateText,
  STATE_LABELS,
  supportExplanation,
  type ExplorerItem,
  type ReadSlot
} from '@/lib/explorer_view';

const RPM: SensorDefinition = {
  kind: 'PID',
  code: '0C',
  name: 'Régimen del motor',
  nameEn: 'Engine RPM',
  summary: 'Vueltas por minuto del cigüeñal: lo que marca el cuentarrevoluciones.',
  unit: 'rpm',
  decode: { type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 4, offset: 0 },
  category: 'Motor',
  min: 0,
  max: 16383.75,
  vizKind: 'gauge',
  decimals: 0,
  source: 'obd_standard'
};
const HVAC: SensorDefinition = {
  kind: 'DID',
  code: '0093',
  name: 'Presión refrigerante HVAC',
  nameEn: 'HVAC Refrigerant Pressure',
  summary: 'Presión del gas en el lado de alta del circuito de aire acondicionado.',
  unit: 'bar',
  decode: { type: 'LINEAR', scale: 0.1, offset: 0 },
  category: 'Climatización',
  min: 0,
  max: 25,
  vizKind: 'line',
  decimals: 1,
  source: 'vag_curated',
  odxId: 'IDE00193'
};
const INDEX = new Map<string, SensorDefinition>([
  ['PID:0C', RPM],
  ['DID:0093', HVAC]
]);

function code(kind: 'PID' | 'DID', id: string, status: DiscoveredCode['status']): DiscoveredCode {
  const supported = status === 'SUPPORTED';
  return DiscoveredCode.create({
    kind,
    id,
    ecuAddress: '7E0',
    status,
    payloadLength: supported ? 2 : undefined,
    sampleBytes: supported ? [0x1a, 0xf8] : undefined,
    nrc: status === 'NEGATIVE' || status === 'LOCKED' ? 0x31 : undefined
  });
}

const ITEMS: ExplorerItem[] = buildExplorerItems(
  [
    code('PID', '0C', 'SUPPORTED'),
    code('DID', '0093', 'SUPPORTED'),
    code('PID', '5E', 'SUPPORTED'),
    code('DID', '1234', 'NOT_SUPPORTED'),
    code('DID', '4321', 'NEGATIVE')
  ],
  INDEX
);
const byKey = (k: string): ExplorerItem => ITEMS.find((i) => i.key === k)!;

const ok = (value: number, withinRange = true, rawHex?: string): ReadSlot => ({
  ok: true,
  dto: { did: 'x', value, unit: '', withinRange, range: [0, 0], rawHex },
  at: 2000,
  prevAt: 1000
});

describe('buildExplorerItems', () => {
  it('keeps all the codes (also the incompatible ones) and classifies the origin', () => {
    expect(ITEMS.map((i) => [i.key, i.origin])).toEqual([
      ['PID:0C', 'sae'],
      ['DID:0093', 'oem'],
      ['PID:5E', 'unknown'],
      ['DID:1234', 'unknown'],
      ['DID:4321', 'unknown']
    ]);
    expect(byKey('PID:0C').name).toBe('Régimen del motor');
    expect(byKey('PID:5E').name).toBe('Dato sin identificar');
    expect(byKey('DID:0093').label).toBe('DID 0093');
  });
});

describe('buildExplorerItems — support bitmaps (SPEC 0056)', () => {
  it('drops PID 20/40 (supported-PID bitmaps the scanner reports as codes) but keeps DID 0020', () => {
    const items = buildExplorerItems([code('PID', '20', 'SUPPORTED'), code('PID', '40', 'SUPPORTED'), code('DID', '0020', 'SUPPORTED'), code('PID', '0C', 'SUPPORTED')], INDEX);
    expect(items.map((i) => i.key)).toEqual(['DID:0020', 'PID:0C']);
  });
});

describe('deriveState', () => {
  it('not compatible if the discovery did not report it as supported, even if there is a reading', () => {
    expect(deriveState(byKey('DID:1234'), ok(1))).toBe('not_compatible');
  });
  it('not compatible if the live reading said NRC 0x31 / NO DATA', () => {
    expect(deriveState(byKey('PID:0C'), { ok: false, unsupported: true, at: 1 })).toBe('not_compatible');
  });
  it('discovered if it has not been read yet or the reading failed without a response', () => {
    expect(deriveState(byKey('PID:0C'), undefined)).toBe('discovered');
    expect(deriveState(byKey('PID:0C'), { ok: false, unsupported: false, at: 1 })).toBe('discovered');
  });
  it('responding if it answers but the value is not valid (out of range, raw or non-numeric)', () => {
    expect(deriveState(byKey('PID:0C'), ok(99999, false))).toBe('responding');
    expect(deriveState(byKey('PID:5E'), ok(2, true, '1AF8'))).toBe('responding');
    expect(deriveState(byKey('PID:0C'), ok(Number.NaN))).toBe('responding');
  });
  it('valid reading only with definition, decoded and within range', () => {
    expect(deriveState(byKey('PID:0C'), ok(850))).toBe('valid');
  });
  it('each state has its own text', () => {
    const texts = Object.values(STATE_LABELS);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('countItems', () => {
  it('discovered = all; available + not compatible = discovered', () => {
    const slots = { 'PID:0C': { ok: false, unsupported: true, at: 1 } as ReadSlot };
    expect(countItems(ITEMS, slots)).toEqual({ discovered: 5, available: 2, notCompatible: 3, protected: 0 });
  });
});

describe('matchesQuery', () => {
  it('empty matches everything', () => {
    expect(matchesQuery(byKey('PID:0C'), '   ')).toBe(true);
  });
  it('by PID with or without prefix and case-insensitive', () => {
    expect(matchesQuery(byKey('PID:0C'), '0c')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'pid 0C')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'PID:0C')).toBe(true);
  });
  it('by DID and by its ODX alias', () => {
    expect(matchesQuery(byKey('DID:0093'), '0093')).toBe(true);
    expect(matchesQuery(byKey('DID:0093'), 'ide00193')).toBe(true);
  });
  it('by the SAE English name (SPEC 0056)', () => {
    expect(matchesQuery(byKey('PID:0C'), 'engine rpm')).toBe(true);
    expect(matchesQuery(byKey('DID:0093'), 'refrigerant')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'refrigerant')).toBe(false);
  });
  it('the description starts with the plain-language summary (SPEC 0056)', () => {
    expect(byKey('PID:0C').description).toMatch(/^Vueltas por minuto del cigüeñal/);
    expect(byKey('PID:0C').description).toContain('Dato estándar OBD-II');
  });
  it('by description without accents', () => {
    expect(matchesQuery(byKey('PID:0C'), 'regimen')).toBe(true);
    expect(matchesQuery(byKey('DID:0093'), 'climatizacion')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'presion')).toBe(false);
  });
});

describe('filterItems', () => {
  const run = (filter: Parameters<typeof filterItems>[1]['filter'], query = '', fav: string[] = []): string[] =>
    filterItems(ITEMS, { filter, query, favorites: new Set(fav) }).map((i) => i.key);

  it('SAE, manufacturer and unknown', () => {
    expect(run('sae')).toEqual(['PID:0C']);
    expect(run('oem')).toEqual(['DID:0093']);
    expect(run('unknown')).toEqual(['PID:5E', 'DID:1234', 'DID:4321']);
  });
  it('favorites, combinable with the search', () => {
    expect(run('favorites', '', ['DID:0093', 'PID:0C'])).toEqual(['PID:0C', 'DID:0093']);
    expect(run('favorites', 'hvac', ['DID:0093', 'PID:0C'])).toEqual(['DID:0093']);
    expect(run('favorites')).toEqual([]);
  });
  it('all + search without matches = empty', () => {
    expect(run('all')).toHaveLength(5);
    expect(run('all', 'zzz')).toEqual([]);
  });
});

describe('formulaText and updateRateText', () => {
  it('describes each formula type with the unit', () => {
    expect(formulaText(RPM)).toBe('(A·256+B) × 1 / 4 + 0 → rpm');
    expect(formulaText(HVAC)).toBe('A × 0.1 + 0 → bar');
    expect(formulaText({ ...RPM, unit: '', decode: { type: 'BITFIELD', bitPosition: 3 } })).toBe('bit 3 del byte A (sí/no)');
    expect(formulaText(undefined)).toBe('Sin fórmula: se muestran los bytes en crudo');
  });
  it('rate according to the interval between the last two readings', () => {
    expect(updateRateText(undefined)).toBe('Sin lecturas todavía');
    expect(updateRateText(ok(1))).toBe('cada 1,0 s');
    const dto = { did: 'x', value: 1, unit: '', withinRange: true, range: [0, 0] as [number, number] };
    expect(updateRateText({ ok: true, dto, at: 5 })).toBe('Una lectura');
  });
});

describe('protected state (SPEC 0057)', () => {
  function negative(id: string, status: 'LOCKED' | 'NEGATIVE' | 'NOT_SUPPORTED' | 'INCONCLUSIVE', nrc?: number, ecu = '7E0'): DiscoveredCode {
    return DiscoveredCode.create({ kind: 'DID', id, ecuAddress: ecu, status, nrc });
  }
  const PROTECTED_ITEMS = buildExplorerItems(
    [
      negative('0020', 'LOCKED', 0x33),
      negative('0010', 'NEGATIVE', 0x7f),
      negative('0011', 'NEGATIVE', 0x7e),
      negative('0012', 'NEGATIVE', 0x22),
      negative('0013', 'NEGATIVE', 0x12),
      negative('0014', 'NOT_SUPPORTED'),
      negative('0015', 'INCONCLUSIVE'),
      code('PID', '0C', 'SUPPORTED')
    ],
    INDEX
  );
  const get = (k: string): ExplorerItem => PROTECTED_ITEMS.find((i) => i.key === k)!;

  it('LOCKED and NEGATIVE 0x7F/0x7E/0x22 are protected; the rest stays not compatible', () => {
    expect(['DID:0020', 'DID:0010', 'DID:0011', 'DID:0012'].map((k) => deriveState(get(k), undefined))).toEqual([
      'protected',
      'protected',
      'protected',
      'protected'
    ]);
    expect(['DID:0013', 'DID:0014', 'DID:0015'].map((k) => deriveState(get(k), undefined))).toEqual([
      'not_compatible',
      'not_compatible',
      'not_compatible'
    ]);
    expect(STATE_LABELS.protected).toBe('Protegido');
  });

  it('counts protected apart: available = discovered - not compatible - protected', () => {
    expect(countItems(PROTECTED_ITEMS, {})).toEqual({ discovered: 8, available: 1, notCompatible: 3, protected: 4 });
  });

  it('the protected filter keeps only protected items', () => {
    const keys = filterItems(PROTECTED_ITEMS, { query: '', filter: 'protected', favorites: new Set() }).map((i) => i.key);
    expect(keys).toEqual(['DID:0020', 'DID:0010', 'DID:0011', 'DID:0012']);
  });

  it('explains each cause in plain Spanish', () => {
    expect(supportExplanation(get('DID:0020'))).toMatch(/acceso de seguridad/);
    expect(supportExplanation(get('DID:0010'))).toMatch(/sesión especial/);
    expect(supportExplanation(get('DID:0011'))).toMatch(/sesión especial/);
    expect(supportExplanation(get('DID:0012'))).toMatch(/condiciones/);
    expect(supportExplanation(get('DID:0013'))).toMatch(/0x12/);
    expect(supportExplanation(get('DID:0014'))).toMatch(/no ofrece/);
    expect(supportExplanation(get('DID:0015'))).toMatch(/no ha contestado/);
    expect(supportExplanation(get('PID:0C'))).toBeNull();
  });

  it('codes of another ECU get an @ECU key, its name and no catalog identification', () => {
    const [item] = buildExplorerItems(
      [DiscoveredCode.create({ kind: 'DID', id: '0093', ecuAddress: '7E1', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] })],
      INDEX
    );
    expect(item.key).toBe('DID:0093@7E1');
    expect(item.ecuName).toBe('Cambio');
    expect(item.definition).toBeUndefined();
    expect(item.origin).toBe('unknown');
    expect(get('DID:0020').ecuName).toBe('Motor');
  });

  it('SPEC 0062: a unit code is identified only by its own unit entry, with the unit name', () => {
    const index = catalogIndex();
    const unitCode = (id: string, ecuAddress: string): DiscoveredCode =>
      DiscoveredCode.create({ kind: 'DID', id, ecuAddress, status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x77] });
    const [cluster, sameNumberOnHvac, engineNumberOnCluster] = buildExplorerItems(
      [unitCode('1014', '714'), unitCode('1014', '746'), unitCode('11BD', '714')],
      index
    );
    expect(cluster.key).toBe('DID:1014@714');
    expect(cluster.definition?.name).toBe('Temperatura exterior');
    expect(cluster.ecuName).toBe('Cuadro de instrumentos');
    expect(cluster.origin).not.toBe('unknown');
    expect(sameNumberOnHvac.definition).toBeUndefined();
    expect(engineNumberOnCluster.definition).toBeUndefined();
  });
});
