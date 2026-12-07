import { faultCountText, groupDtcsByUnit, monitorRows, NO_FAULTS_TEXT, splitDtcGroups, unitDtcLabel } from '@/lib/unit_dtc_view';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';
import { monitorName } from '@/core/value_objects/monitor_results';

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

describe('groupDtcsByUnit', () => {
  it('engine first (OBD 7E8 + its UDS codes), then units in read order with notes', () => {
    const report: DtcReport = {
      dtcs: [dtc('P0301', { ecu: '7E8' }), dtc('P0420', { ecu: '7E0', source: 'uds', unitName: 'Motor', status: 'pending' }), dtc('B1234', { ecu: '714', source: 'uds', unitName: 'Cuadro de instrumentos' })],
      freezeFrame: null,
      errors: [],
      units: [
        { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [] },
        { ecu: '714', unitName: 'Cuadro de instrumentos', outcome: 'ok', dtcs: [] },
        { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] },
        { ecu: '746', unitName: 'Climatización', outcome: 'too_long', dtcs: [], message: 'Respuesta demasiado larga para el adaptador' }
      ]
    };
    expect(groupDtcsByUnit(report).map((g) => [g.key, g.title, g.dtcs.map((d) => d.code), g.note ?? null])).toEqual([
      ['engine', 'Motor', ['P0301', 'P0420'], null],
      ['714', 'Cuadro de instrumentos', ['B1234'], null],
      ['710', 'Pasarela', [], NO_FAULTS_TEXT],
      ['746', 'Climatización', [], 'Respuesta demasiado larga para el adaptador']
    ]);
  });

  it('OBD codes from another 7Ex ECU get their own group; a report without units has only the engine', () => {
    const groups = groupDtcsByUnit({ dtcs: [dtc('P0700', { ecu: '7E9' })], freezeFrame: null, errors: [] });
    expect(groups.map((g) => g.key)).toEqual(['engine', '7E1']);
    expect(groups[0].note).toBe(NO_FAULTS_TEXT);
  });
});

describe('unitDtcLabel', () => {
  it('UDS code with failure type, status and permanent flag', () => {
    expect(unitDtcLabel(dtc('B1234', { udsCode: 'B1234-1B', status: 'pending' }))).toBe('B1234-1B · pendiente');
    expect(unitDtcLabel(dtc('P0420', { permanent: true }))).toBe('P0420 · confirmada · permanente');
  });
});

describe('monitorRows', () => {
  it('failed tests first, value against limits in Spanish decimals', () => {
    const rows = monitorRows([
      { mid: 0x01, tid: 0x01, uasId: 0x0b, value: 0.45, min: 0.1, max: 0.9, unit: 'V', scaled: true, pass: true },
      { mid: 0xa3, tid: 0x0b, uasId: 0x24, value: 12, min: 0, max: 10, unit: '', scaled: true, pass: false },
      { mid: 0x21, tid: 0x80, uasId: 0x50, value: 300, min: 0, max: 500, unit: '', scaled: false, pass: true }
    ]);
    expect(rows.map((r) => r.key)).toEqual(['163:11', '1:1', '33:128']);
    expect(rows[0].label).toBe(`${monitorName(0xa3)} · prueba 0B · fallida`);
    expect(rows[1].detail).toBe('Valor 0,45 V; límites 0,1 a 0,9 V.');
    expect(rows[2].detail).toBe('Valor 300; límites 0 a 500 (sin escala).');
  });
});

describe('splitDtcGroups / faultCountText (SPEC 0076)', () => {
  const groups = [
    { key: 'engine', title: 'Motor', dtcs: [dtc('P0301'), dtc('P0420', { status: 'pending' }), dtc('P0171', { status: 'pending' })] },
    { key: '710', title: 'Pasarela', dtcs: [], note: NO_FAULTS_TEXT },
    { key: '746', title: 'Clima', dtcs: [], note: 'No responde' },
    { key: '714', title: 'Cuadro', dtcs: [dtc('B1234')] },
    { key: '715', title: 'ABS', dtcs: [], note: NO_FAULTS_TEXT }
  ];

  it('splits in order into with faults, faultless and unread', () => {
    const { withFaults, faultless, unread } = splitDtcGroups(groups);
    expect(withFaults.map((g) => g.key)).toEqual(['engine', '714']);
    expect(faultless.map((g) => g.key)).toEqual(['710', '715']);
    expect(unread.map((g) => g.key)).toEqual(['746']);
  });

  it('counts confirmed and pending with singular/plural', () => {
    expect(faultCountText(groups[0])).toBe('1 confirmada · 2 pendientes');
    expect(faultCountText(groups[3])).toBe('1 confirmada');
    expect(faultCountText({ key: 'x', title: 'x', dtcs: [dtc('P1', { status: 'pending' })] })).toBe('1 pendiente');
  });
});
