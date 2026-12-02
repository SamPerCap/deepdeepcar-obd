/** Auditoría P1-5 — perfiles de tensión: chequeo y alertas con el umbral del perfil elegido. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

import { VOLTAGE_PROFILES, DEFAULT_VOLTAGE_PROFILE_ID, sustainedMax } from './voltage_profiles';
import { evaluateHealth, HEALTH_THRESHOLDS, type HealthSample } from '@/application/services/health_check_service';
import { AlertEngine, ALERT_THRESHOLDS, buildAlertRules } from '@/application/services/alert_engine';

const smart = VOLTAGE_PROFILES.smart_alternator;
const conv = VOLTAGE_PROFILES.conventional;
const running = (voltages: number[]): HealthSample[] =>
  voltages.map((voltage, i) => ({ tMs: i * 1000, rpm: 800, voltage, coolantC: null, stft: null, ltft: null, runTimeS: null }));
const charging = (s: HealthSample[], p = conv) => evaluateHealth(s, p).checks.find((c) => c.id === 'charging')!;

describe('perfiles de tensión (P1-5)', () => {
  it('el perfil convencional conserva los umbrales históricos (SPEC 0049/0050)', () => {
    expect(conv.chargeGreenMin).toBe(HEALTH_THRESHOLDS.chargeVoltMin);
    expect(conv.restGreen).toBe(HEALTH_THRESHOLDS.restVoltGreen);
    expect(conv.lowVoltage).toBe(ALERT_THRESHOLDS.lowVoltage);
  });

  it('el coche de referencia (1.0 TSI) usa por defecto el alternador inteligente', () => {
    expect(DEFAULT_VOLTAGE_PROFILE_ID).toBe('smart_alternator');
  });

  it('sustainedMax = el nivel más alto mantenido durante n muestras seguidas', () => {
    const xs = [12.4, 12.5, 14.6, 12.5, 13.9, 13.8, 14.0, 12.6];
    const n = 3;
    let expected = -Infinity;
    for (let i = 0; i + n <= xs.length; i++) expected = Math.max(expected, Math.min(...xs.slice(i, i + n)));
    expect(sustainedMax(xs, n)).toBe(expected);
    expect(sustainedMax([12], 3)).toBeNull();
  });

  it('crucero a 12,6 V con alternador inteligente: verde; con el convencional sería rojo', () => {
    const cruise = running(Array(6).fill(12.6));
    expect(charging(cruise, smart).traffic).toBe('green');
    expect(charging(cruise, conv).traffic).toBe('red');
  });

  it('inteligente: un pico aislado de carga no basta, cuenta lo sostenido', () => {
    const s = running([11.6, 11.6, 14.5, 11.6, 11.6, 11.6]);
    expect(charging(s, smart).measured).toBe(sustainedMax(s.map((x) => x.voltage as number), HEALTH_THRESHOLDS.minSamples));
    expect(charging(s, smart).traffic).toBe('red');
  });

  it('alerta de tensión baja del perfil inteligente: < lowVoltage durante lowVoltageHoldMs', () => {
    const e = new AlertEngine(buildAlertRules(smart));
    const v = smart.lowVoltage - 0.01;
    expect(e.evaluate({ voltage: v, rpm: 800, coolantC: 90 }, 0)).toEqual([]);
    expect(e.evaluate({ voltage: v, rpm: 800, coolantC: 90 }, smart.lowVoltageHoldMs - 1)).toEqual([]);
    expect(e.evaluate({ voltage: v, rpm: 800, coolantC: 90 }, smart.lowVoltageHoldMs).map((a) => a.id)).toEqual(['lowVoltage']);
  });

  it('11,95 V en marcha no alerta con el perfil inteligente (sí con el convencional)', () => {
    const run = (p = conv) => {
      const e = new AlertEngine(buildAlertRules(p));
      return [0, p.lowVoltageHoldMs].flatMap((t) => e.evaluate({ voltage: 11.95, rpm: 800, coolantC: 90 }, t)).map((a) => a.id);
    };
    expect(run(smart)).toEqual([]);
    expect(run(conv)).toEqual(['lowVoltage']);
  });
});
