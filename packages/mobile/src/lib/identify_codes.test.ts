import { Buffer } from 'buffer';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { DiscoveredCodeProps } from '@/core/value_objects/discovered_code';
import { identifyCodes, isIdentified, fallbackVagSensors } from './identify_codes';
import type { IdentifiedSensor, IdentifiedKnownSensor } from './identify_codes';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

function supported(kind: DiscoveredCodeProps['kind'], id: string, sampleBytes: number[]): DiscoveredCode {
  return DiscoveredCode.create({
    kind,
    id,
    ecuAddress: '7E0',
    status: 'SUPPORTED',
    payloadLength: sampleBytes.length,
    sampleBytes
  });
}

describe('identifyCodes — CA1 (PID estándar)', () => {
  it('identifica PID 0C como Régimen motor (rpm)', () => {
    const result = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])]);
    expect(result).toHaveLength(1);
    expect(result[0].identified).toBe(true);
    const hit = result[0] as IdentifiedKnownSensor;
    expect(hit.definition.name).toBe('Régimen motor');
    expect(hit.definition.unit).toBe('rpm');
    expect(hit.label).toBe('PID 0C');
  });

  it('la fórmula de 0C decodifica [0x1A, 0xF8] → 1726 rpm (oráculo verificado)', () => {
    const hit = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])])[0] as IdentifiedKnownSensor;
    const translator = new ODXTranslator(new Map([['0C', toOdxFormula(hit.definition)]]));
    expect(translator.parse('0C', Buffer.from([0x1a, 0xf8])).value).toBe(1726);
  });
});

describe('identifyCodes — CA2 (DID VAG curado)', () => {
  it('identifica DID 0093 como la entrada equivalente a IDE00193', () => {
    const result = identifyCodes([supported('DID', '0093', [0x18])]);
    expect(result).toHaveLength(1);
    expect(result[0].identified).toBe(true);
    const hit = result[0] as IdentifiedKnownSensor;
    expect(hit.definition.odxId).toBe('IDE00193');
    expect(hit.definition.name).toBe('Presión Refrigerante HVAC');
    expect(hit.definition.unit).toBe('bar');
    expect(hit.definition.min).toBe(5);
    expect(hit.definition.max).toBe(16);
    expect(hit.definition.source).toBe('vag_curated');
  });
});

describe('identifyCodes — CA3 (no identificados y no soportados)', () => {
  it('un SUPPORTED fuera de catálogo produce entrada unidentified con etiqueta y sampleBytes', () => {
    const result = identifyCodes([supported('DID', 'ABCD', [0x01, 0x02])]);
    expect(result).toHaveLength(1);
    expect(result[0].identified).toBe(false);
    expect(result[0].label).toBe('IDEABCD');
    expect(result[0].payloadLength).toBe(2);
    expect(result[0].sampleBytes).toEqual([0x01, 0x02]);
    expect('definition' in result[0]).toBe(false);
  });

  it('NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE no producen entrada', () => {
    const codes = [
      DiscoveredCode.create({ kind: 'PID', id: '01', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
      DiscoveredCode.create({ kind: 'PID', id: '02', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 }),
      DiscoveredCode.create({ kind: 'PID', id: '03', ecuAddress: '7E0', status: 'NEGATIVE', nrc: 0x22 }),
      DiscoveredCode.create({ kind: 'PID', id: '04', ecuAddress: '7E0', status: 'INCONCLUSIVE' })
    ];
    expect(identifyCodes(codes)).toHaveLength(0);
  });

  it('preserva el orden de entrada y acepta un índice inyectado', () => {
    const codes = [supported('PID', '0C', [0x1a, 0xf8]), supported('DID', 'ABCD', [0x01])];
    const result = identifyCodes(codes, new Map<string, SensorDefinition>());
    expect(result).toHaveLength(2);
    expect(result[0].identified).toBe(false);
    expect(result[0].code).toBe('0C');
    expect(result[1].identified).toBe(false);
    expect(result[1].code).toBe('ABCD');
  });
});

describe('fallbackVagSensors / isIdentified (SPEC 0034)', () => {
  it('sintetiza el catálogo VAG como identificados sin datos de lectura', () => {
    const sensors = fallbackVagSensors();
    expect(sensors).toHaveLength(3);
    expect(sensors.map((s) => `${s.kind}:${s.code}`)).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);
    expect(sensors.map((s) => s.label)).toEqual(['IDE0093', 'IDE0001', 'IDE0002']);
    for (const s of sensors) {
      expect(s.identified).toBe(true);
      expect(s.payloadLength).toBe(0);
      expect(s.sampleBytes).toEqual([]);
      expect(s.ecuAddress).toBe('7E0');
    }
    expect(sensors[0].definition.odxId).toBe('IDE00193');
  });

  it('isIdentified estrecha el tipo', () => {
    const mixed: IdentifiedSensor[] = [...fallbackVagSensors()];
    const known = mixed.filter(isIdentified);
    expect(known).toHaveLength(3);
    expect(known[0].definition.name).toBe('Presión Refrigerante HVAC');
  });
});
