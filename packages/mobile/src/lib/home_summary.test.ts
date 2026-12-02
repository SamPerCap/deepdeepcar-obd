import { vehicleFromVin, faultSummary, healthCardFromReading, HOME_HEALTH_REFS } from '@/lib/home_summary';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const dtc = (code: string, status: 'stored' | 'pending'): ReportedDtc =>
  ({ code, system: 'P', generic: true, status, description: 'x', severity: 'medium' }) as unknown as ReportedDtc;
const report = (dtcs: ReportedDtc[], errors: DtcReport['errors'] = []): DtcReport => ({ dtcs, freezeFrame: null, errors });
const reading = (value: number): SensorReadingResponseDTO => ({ did: 'x', value, unit: '', withinRange: true, range: [0, 0] });

describe('vehicleFromVin', () => {
  it('sin VIN no inventa coche', () => {
    const v = vehicleFromVin(null);
    expect(v.identified).toBe(false);
    expect(v.title).toBe('Vehículo sin identificar');
  });
  it('reconoce el fabricante por el WMI y el año modelo (posición 10)', () => {
    // VSS = SEAT; posición 10 'H' = 2017
    const v = vehicleFromVin('VSSZZZ6JZHR000001');
    expect(v.identified).toBe(true);
    expect(v.make).toBe('SEAT');
    expect(v.title).toBe('SEAT');
    expect(v.subtitle).toContain('2017');
  });
  it('fabricante desconocido: lo dice y muestra el WMI', () => {
    const v = vehicleFromVin('XXXZZZ6JZHR000001');
    expect(v.make).toBeNull();
    expect(v.title).toContain('XXX');
  });
  it('año: dígitos = 2001-2009, letras sin I/O/Q/U/Z = 2010-2030', () => {
    expect(vehicleFromVin('WVWZZZ1KZ9W000001').subtitle).toContain('2009');
    expect(vehicleFromVin('WVWZZZ1KZAW000001').subtitle).toContain('2010');
    expect(vehicleFromVin('WVWZZZ1KZYW000001').subtitle).toContain('2030');
    expect(vehicleFromVin('WVWZZZ1KZZW000001').subtitle).not.toMatch(/20\d\d/);
  });
});

describe('faultSummary', () => {
  it('sin leer: estado vacío honesto, nunca "todo en rango"', () => {
    const s = faultSummary(null, null);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Aún no has leído el coche');
  });
  it('testigo encendido = problema aunque no haya DTC leídos', () => {
    expect(faultSummary(null, true).state).toBe('problem');
    expect(faultSummary(report([]), true).title).toMatch(/testigo/i);
  });
  it('confirmadas = problema, con conteo en singular/plural', () => {
    expect(faultSummary(report([dtc('P0301', 'stored')]), false).title).toBe('1 avería confirmada');
    expect(faultSummary(report([dtc('P0301', 'stored'), dtc('P0302', 'stored'), dtc('P0420', 'pending')]), false)).toMatchObject({
      state: 'problem',
      title: '2 averías confirmadas',
    });
  });
  it('solo pendientes = revisar', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')]), false)).toMatchObject({ state: 'attention', title: '1 avería pendiente' });
  });
  it('sin códigos: dice "en la última lectura" y el estado del testigo si se conoce', () => {
    const ok = faultSummary(report([]), false);
    expect(ok.state).toBe('ok');
    expect(ok.title).toBe('Sin averías en la última lectura');
    expect(ok.detail).toMatch(/testigo.*apagado/i);
    expect(faultSummary(report([]), null).detail).toMatch(/no leído/i);
  });
  it('modos que fallaron se avisan', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')], [{ mode: '07', error: 'NO DATA' }]), false).detail).toMatch(/no respondi/i);
  });
});

describe('healthCardFromReading', () => {
  it('sin lectura → nodata', () => {
    expect(healthCardFromReading('battery', null)).toEqual({ state: 'nodata' });
  });
  it('batería por umbrales', () => {
    expect(healthCardFromReading('battery', reading(14.1))).toMatchObject({ state: 'ok', value: '14.1' });
    expect(healthCardFromReading('battery', reading(12.0)).state).toBe('warn');
    expect(healthCardFromReading('battery', reading(11.2)).state).toBe('danger');
    expect(healthCardFromReading('battery', reading(15.6)).state).toBe('danger');
  });
  it('refrigerante por umbrales', () => {
    expect(healthCardFromReading('coolant', reading(90))).toMatchObject({ state: 'ok', value: '90' });
    // Umbrales del catálogo (PID 05): Revisar desde 105, Problema desde 108.
    expect(healthCardFromReading('coolant', reading(106)).state).toBe('warn');
    expect(healthCardFromReading('coolant', reading(108)).state).toBe('danger');
    expect(healthCardFromReading('coolant', reading(120)).state).toBe('danger');
  });
  it('lectura raw (sin catálogo) no se interpreta', () => {
    expect(healthCardFromReading('battery', { ...reading(2), rawHex: '3A9C' })).toEqual({ state: 'nodata' });
  });
  it('refs OBD estándar', () => {
    expect(HOME_HEALTH_REFS).toEqual({ battery: 'PID:42', coolant: 'PID:05' });
  });
});

describe('faultSummary: ausente nunca es correcto (UI paso 5b)', () => {
  it('testigo apagado pero averías sin leer: no disponible, no correcto', () => {
    const s = faultSummary(null, false);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Testigo de motor apagado');
    expect(s.detail).toMatch(/averías no leídas/i);
  });
  it('sin códigos pero algún modo no respondió: no disponible (lectura incompleta)', () => {
    const s = faultSummary(report([], [{ mode: '03', error: 'NO DATA' }]), false);
    expect(s.state).toBe('unread');
    expect(s.title).toBe('Lectura de averías incompleta');
  });
  it('códigos presentes mandan aunque algún modo fallara', () => {
    expect(faultSummary(report([dtc('P0420', 'pending')], [{ mode: '03', error: 'NO DATA' }]), false).state).toBe('attention');
  });
});
