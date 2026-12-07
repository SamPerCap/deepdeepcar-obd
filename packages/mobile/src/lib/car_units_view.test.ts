import { unitFaults, unitGroupKey, unitSensorCount } from '@/lib/car_units_view';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';

const dtc = (code: string, over: Partial<ReportedDtc> = {}): ReportedDtc => ({
  code,
  system: code[0] as ReportedDtc['system'],
  generic: true,
  description: 'x',
  severity: 'unknown',
  known: false,
  status: 'stored',
  ...over
});

const report: DtcReport = {
  dtcs: [dtc('P0301', { ecu: '7E8' }), dtc('B1234', { ecu: '714', source: 'uds', unitName: 'Cuadro' }), dtc('B1235', { ecu: '714', source: 'uds', unitName: 'Cuadro' })],
  freezeFrame: null,
  errors: [],
  units: [
    { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [] },
    { ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [] },
    { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] },
    { ecu: '746', unitName: 'Clima', outcome: 'no_answer', dtcs: [], message: 'No responde' }
  ]
};

describe('car_units_view (SPEC 0075)', () => {
  it('maps the engine address to the engine group', () => {
    expect(unitGroupKey('7E0')).toBe('engine');
    expect(unitGroupKey('714')).toBe('714');
  });

  it('fault word per unit: faults, faultless, outcome note, unread', () => {
    expect(unitFaults('7E0', report)).toMatchObject({ state: 'faults', word: '1 avería' });
    expect(unitFaults('714', report)).toMatchObject({ state: 'faults', word: '2 averías' });
    expect(unitFaults('710', report)).toMatchObject({ state: 'ok', word: 'sin averías' });
    expect(unitFaults('746', report)).toMatchObject({ state: 'note', word: 'No responde' });
    expect(unitFaults('715', report)).toMatchObject({ state: 'unread', word: 'sin leer', group: null });
    expect(unitFaults('714', null)).toMatchObject({ state: 'unread' });
  });

  it('a report without unit reads covers the engine only', () => {
    const old: DtcReport = { dtcs: [], freezeFrame: null, errors: [] };
    expect(unitFaults('7E0', old).state).toBe('ok');
    expect(unitFaults('714', old).state).toBe('unread');
  });

  it('counts the supported codes of that unit only', () => {
    const code = (id: string, ecu: string, status: 'SUPPORTED' | 'NOT_SUPPORTED') =>
      DiscoveredCode.create({ kind: 'DID', id, ecuAddress: ecu, status, ...(status === 'SUPPORTED' ? { payloadLength: 1, sampleBytes: [1] } : {}) });
    const reports = [
      DiscoveryReport.create('v', '7E0', [code('0001', '7E0', 'SUPPORTED')]),
      DiscoveryReport.create('v', '714', [code('2203', '714', 'SUPPORTED'), code('2204', '714', 'SUPPORTED'), code('2205', '714', 'NOT_SUPPORTED')])
    ];
    expect(unitSensorCount('714', reports)).toBe(2);
    expect(unitSensorCount('7E0', reports)).toBe(1);
    expect(unitSensorCount('746', reports)).toBe(0);
  });
});
