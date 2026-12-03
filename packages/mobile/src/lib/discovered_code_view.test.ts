/**
 * SPEC 0028 (contract §7.2) — discovered_code_view.ts: pure presentation
 * helpers (codeLabel/sensorNameForCode/STATUS_LABELS) that back RF6/CA5's
 * results list. `sensorNameForCode`'s cross-match is best-effort (contract's
 * hardware note, §7): SENSOR_CATALOG's 'IDE00193' ends with the scanner's
 * 4-hex '0193', so that pair is used here as the matching case.
 */
import { codeLabel, sensorNameForCode, STATUS_LABELS, sampleBytesHex, otherEcusSummary } from './discovered_code_view';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';

describe('codeLabel', () => {
  it('labels a PID code as "PID <id>"', () => {
    const code = DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'NOT_SUPPORTED' });

    expect(codeLabel(code)).toBe('PID 0C');
  });

  it('labels a DID code as "IDE<id>"', () => {
    const code = DiscoveredCode.create({ kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'NOT_SUPPORTED' });

    expect(codeLabel(code)).toBe('IDE0093');
  });
});

describe('sensorNameForCode', () => {
  it('returns the SENSOR_CATALOG name when a DID code matches (IDE00193 ends with the scanner id 0193)', () => {
    const code = DiscoveredCode.create({
      kind: 'DID',
      id: '0193',
      ecuAddress: '7E0',
      status: 'SUPPORTED',
      payloadLength: 1,
      sampleBytes: [0x18]
    });

    expect(sensorNameForCode(code)).toBe('Presión del refrigerante del aire acondicionado');
  });

  it('returns undefined for a DID code with no catalog match', () => {
    const code = DiscoveredCode.create({ kind: 'DID', id: 'FFFF', ecuAddress: '7E0', status: 'NOT_SUPPORTED' });

    expect(sensorNameForCode(code)).toBeUndefined();
  });

  it('returns undefined for a PID code regardless of its id', () => {
    const code = DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'NOT_SUPPORTED' });

    expect(sensorNameForCode(code)).toBeUndefined();
  });
});

describe('STATUS_LABELS', () => {
  it('covers the 5 CodeStatus values with the expected Spanish labels', () => {
    const expected: Record<CodeStatus, string> = {
      SUPPORTED: 'Disponible',
      LOCKED: 'Protegido',
      NEGATIVE: 'Rechazado',
      NOT_SUPPORTED: 'No soportado',
      INCONCLUSIVE: 'Sin respuesta'
    };

    expect(STATUS_LABELS).toEqual(expected);
  });
});

describe('sampleBytesHex (SPEC 0034)', () => {
  it('formats bytes as uppercase hex pairs separated by a space', () => {
    expect(sampleBytesHex([0x1a, 0xf8])).toBe('1A F8');
    expect(sampleBytesHex([0x05])).toBe('05');
  });

  it('returns the em dash for an empty payload', () => {
    expect(sampleBytesHex([])).toBe('—');
  });
});

const supported = (ecu: string, id: string): DiscoveredCode =>
  DiscoveredCode.create({ kind: 'DID', id, ecuAddress: ecu, status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] });

describe('otherEcusSummary (SPEC 0057)', () => {
  it('lists the non-engine ECUs with supported codes', () => {
    const reports = [
      DiscoveryReport.create('v', '7E0', [supported('7E0', '0010')]),
      DiscoveryReport.create('v', '7E1', [supported('7E1', '0030')]),
      DiscoveryReport.create('v', '7E2', [DiscoveredCode.create({ kind: 'DID', id: '0001', ecuAddress: '7E2', status: 'NOT_SUPPORTED' })])
    ];
    expect(otherEcusSummary(reports)).toBe('También en otras centralitas: Cambio (1). Se ven en el explorador.');
  });
  it('null with the engine only', () => {
    expect(otherEcusSummary([DiscoveryReport.create('v', '7E0', [supported('7E0', '0010')])])).toBeNull();
  });
});
