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
  type ExplorerItem,
  type ReadSlot
} from '@/lib/explorer_view';

const RPM: SensorDefinition = {
  kind: 'PID',
  code: '0C',
  name: 'Régimen del motor',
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
  it('mantiene todos los códigos (también los no compatibles) y clasifica el origen', () => {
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

describe('deriveState', () => {
  it('no compatible si el discovery no lo dio por soportado, aunque haya lectura', () => {
    expect(deriveState(byKey('DID:1234'), ok(1))).toBe('not_compatible');
  });
  it('no compatible si la lectura en vivo dijo NRC 0x31 / NO DATA', () => {
    expect(deriveState(byKey('PID:0C'), { ok: false, unsupported: true, at: 1 })).toBe('not_compatible');
  });
  it('descubierto si aún no se ha leído o la lectura falló sin respuesta', () => {
    expect(deriveState(byKey('PID:0C'), undefined)).toBe('discovered');
    expect(deriveState(byKey('PID:0C'), { ok: false, unsupported: false, at: 1 })).toBe('discovered');
  });
  it('responde si contesta pero el valor no es válido (fuera de rango, crudo o no numérico)', () => {
    expect(deriveState(byKey('PID:0C'), ok(99999, false))).toBe('responding');
    expect(deriveState(byKey('PID:5E'), ok(2, true, '1AF8'))).toBe('responding');
    expect(deriveState(byKey('PID:0C'), ok(Number.NaN))).toBe('responding');
  });
  it('lectura válida solo con definición, decodificado y dentro de rango', () => {
    expect(deriveState(byKey('PID:0C'), ok(850))).toBe('valid');
  });
  it('cada estado tiene texto propio', () => {
    const texts = Object.values(STATE_LABELS);
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe('countItems', () => {
  it('descubiertos = todos; disponibles + no compatibles = descubiertos', () => {
    const slots = { 'PID:0C': { ok: false, unsupported: true, at: 1 } as ReadSlot };
    expect(countItems(ITEMS, slots)).toEqual({ discovered: 5, available: 2, notCompatible: 3 });
  });
});

describe('matchesQuery', () => {
  it('vacío casa con todo', () => {
    expect(matchesQuery(byKey('PID:0C'), '   ')).toBe(true);
  });
  it('por PID con o sin prefijo y sin distinguir mayúsculas', () => {
    expect(matchesQuery(byKey('PID:0C'), '0c')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'pid 0C')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'PID:0C')).toBe(true);
  });
  it('por DID y por su alias ODX', () => {
    expect(matchesQuery(byKey('DID:0093'), '0093')).toBe(true);
    expect(matchesQuery(byKey('DID:0093'), 'ide00193')).toBe(true);
  });
  it('por descripción sin tildes', () => {
    expect(matchesQuery(byKey('PID:0C'), 'regimen')).toBe(true);
    expect(matchesQuery(byKey('DID:0093'), 'climatizacion')).toBe(true);
    expect(matchesQuery(byKey('PID:0C'), 'presion')).toBe(false);
  });
});

describe('filterItems', () => {
  const run = (filter: Parameters<typeof filterItems>[1]['filter'], query = '', fav: string[] = []): string[] =>
    filterItems(ITEMS, { filter, query, favorites: new Set(fav) }).map((i) => i.key);

  it('SAE, fabricante y desconocidos', () => {
    expect(run('sae')).toEqual(['PID:0C']);
    expect(run('oem')).toEqual(['DID:0093']);
    expect(run('unknown')).toEqual(['PID:5E', 'DID:1234', 'DID:4321']);
  });
  it('favoritos, combinable con la búsqueda', () => {
    expect(run('favorites', '', ['DID:0093', 'PID:0C'])).toEqual(['PID:0C', 'DID:0093']);
    expect(run('favorites', 'hvac', ['DID:0093', 'PID:0C'])).toEqual(['DID:0093']);
    expect(run('favorites')).toEqual([]);
  });
  it('todos + búsqueda sin coincidencias = vacío', () => {
    expect(run('all')).toHaveLength(5);
    expect(run('all', 'zzz')).toEqual([]);
  });
});

describe('formulaText y updateRateText', () => {
  it('describe cada tipo de fórmula con la unidad', () => {
    expect(formulaText(RPM)).toBe('(A·256+B) × 1 / 4 + 0 → rpm');
    expect(formulaText(HVAC)).toBe('A × 0.1 + 0 → bar');
    expect(formulaText({ ...RPM, unit: '', decode: { type: 'BITFIELD', bitPosition: 3 } })).toBe('bit 3 del byte A (sí/no)');
    expect(formulaText(undefined)).toBe('Sin fórmula: se muestran los bytes en crudo');
  });
  it('frecuencia según el intervalo entre las dos últimas lecturas', () => {
    expect(updateRateText(undefined)).toBe('Sin lecturas todavía');
    expect(updateRateText(ok(1))).toBe('cada 1,0 s');
    const dto = { did: 'x', value: 1, unit: '', withinRange: true, range: [0, 0] as [number, number] };
    expect(updateRateText({ ok: true, dto, at: 5 })).toBe('Una lectura');
  });
});
