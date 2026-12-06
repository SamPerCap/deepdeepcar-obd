import { vehicleFromVin, faultSummary, healthCardFromReading, HOME_HEALTH_REFS } from '@/lib/home_summary';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const dtc = (code: string, status: 'stored' | 'pending'): ReportedDtc =>
  ({ code, system: 'P', generic: true, status, description: 'x', severity: 'medium' }) as unknown as ReportedDtc;
const report = (dtcs: ReportedDtc[], errors: DtcReport['errors'] = []): DtcReport => ({ dtcs, freezeFrame: null, errors });
const reading = (value: number): SensorReadingResponseDTO => ({ did: 'x', value, unit: '', withinRange: true, range: [0, 0] });

describe('vehicleFromVin', () => {
  it('without VIN does not invent a car', () => {
    const v = vehicleFromVin(null);
    expect(v.identified).toBe(false);
    expect(v.title).toBe('Vehículo sin identificar');
  });
  it('recognizes the manufacturer by WMI and the model year (position 10)', () => {
    // VSS = SEAT; position 10 'H' = 2017
    const v = vehicleFromVin('VSSZZZ6JZHR000001');
    expect(v.identified).toBe(true);
    expect(v.make).toBe('SEAT');
    expect(v.title).toBe('SEAT');
    expect(v.subtitle).toContain('2017');
  });
  it('unknown manufacturer: says so and shows the WMI', () => {
    const v = vehicleFromVin('XXXZZZ6JZHR000001');
    expect(v.make).toBeNull();
    expect(v.title).toContain('XXX');
  });
  it('year: digits = 2001-2009, letters without I/O/Q/U/Z = 2010-2030', () => {
    expect(vehicleFromVin('WVWZZZ1KZ9W000001').subtitle).toContain('2009');
    expect(vehicleFromVin('WVWZZZ1KZAW000001').subtitle).toContain('2010');
    expect(vehicleFromVin('WVWZZZ1KZYW000001').subtitle).toContain('2030');
    expect(vehicleFromVin('WVWZZZ1KZZW000001').subtitle).not.toMatch(/20\d\d/);
  });
});

describe('faultSummary', () => {
  it('unread: honest empty state, never "all in range"', () => {
    const s = faultSummary(null, null);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Aún no has leído el coche');
  });
  it('warning light on = problem even if no DTCs were read', () => {
    expect(faultSummary(null, true).state).toBe('problem');
    expect(faultSummary(report([]), true).title).toMatch(/testigo/i);
  });
  it('SPEC 0063: a unit that could not be read makes the read incomplete; one that does not offer it does not', () => {
    const unit = (outcome: string) => ({ ecu: '714', unitName: 'Cuadro', outcome, dtcs: [] });
    const unread = faultSummary({ ...report([]), units: [unit('no_answer')] } as Parameters<typeof faultSummary>[0], false);
    expect(unread).toMatchObject({ state: 'unread', title: 'Lectura de averías incompleta' });
    expect(unread.detail).toMatch(/1 centralita no se pudo leer/);
    expect(faultSummary({ ...report([]), units: [unit('not_offered'), unit('ok')] } as Parameters<typeof faultSummary>[0], false).state).toBe('ok');
  });
  it('confirmed = problem, with singular/plural count', () => {
    expect(faultSummary(report([dtc('P0301', 'stored')]), false).title).toBe('1 avería confirmada');
    expect(faultSummary(report([dtc('P0301', 'stored'), dtc('P0302', 'stored'), dtc('P0420', 'pending')]), false)).toMatchObject({
      state: 'problem',
      title: '2 averías confirmadas',
    });
  });
  it('only pending = review', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')]), false)).toMatchObject({ state: 'attention', title: '1 avería pendiente' });
  });
  it('no codes: says "in the last reading" and the warning light state if known', () => {
    const ok = faultSummary(report([]), false);
    expect(ok.state).toBe('ok');
    expect(ok.title).toBe('Sin averías en la última lectura');
    expect(ok.detail).toMatch(/testigo.*apagado/i);
    expect(faultSummary(report([]), null).detail).toMatch(/no leído/i);
  });
  it('modes that failed are reported', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')], [{ mode: '07', error: 'NO DATA' }]), false).detail).toMatch(/no respondi/i);
  });
});

describe('healthCardFromReading', () => {
  it('no reading → nodata', () => {
    expect(healthCardFromReading('battery', null)).toEqual({ state: 'nodata' });
  });
  it('battery by thresholds', () => {
    expect(healthCardFromReading('battery', reading(14.1))).toMatchObject({ state: 'ok', value: '14.1' });
    expect(healthCardFromReading('battery', reading(12.0)).state).toBe('warn');
    expect(healthCardFromReading('battery', reading(11.2)).state).toBe('danger');
    expect(healthCardFromReading('battery', reading(15.6)).state).toBe('danger');
  });
  it('coolant by thresholds', () => {
    expect(healthCardFromReading('coolant', reading(90))).toMatchObject({ state: 'ok', value: '90' });
    // Catalog thresholds (PID 05): Revisar from 105, Problema from 108.
    expect(healthCardFromReading('coolant', reading(106)).state).toBe('warn');
    expect(healthCardFromReading('coolant', reading(108)).state).toBe('danger');
    expect(healthCardFromReading('coolant', reading(120)).state).toBe('danger');
  });
  it('raw reading (no catalog) is not interpreted', () => {
    expect(healthCardFromReading('battery', { ...reading(2), rawHex: '3A9C' })).toEqual({ state: 'nodata' });
  });
  it('standard OBD refs', () => {
    expect(HOME_HEALTH_REFS).toEqual({ battery: 'PID:42', coolant: 'PID:05' });
  });
});

describe('faultSummary: absent is never correct (UI step 5b)', () => {
  it('warning light off but faults unread: unavailable, not correct', () => {
    const s = faultSummary(null, false);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Testigo de motor apagado');
    expect(s.detail).toMatch(/averías no leídas/i);
  });
  it('no codes but some mode did not answer: unavailable (incomplete reading)', () => {
    const s = faultSummary(report([], [{ mode: '03', error: 'NO DATA' }]), false);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Lectura de averías incompleta');
  });
  it('present codes take precedence even if some mode failed', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')], [{ mode: '03', error: 'NO DATA' }]), false).state).toBe('attention');
  });
});
