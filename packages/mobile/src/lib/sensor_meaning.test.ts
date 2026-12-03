import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';
import { voltageBands } from '@/core/value_objects/threshold_bands';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { formatNumberEs, normalRangeText, sensorSearchText } from './sensor_meaning';

function def(overrides: Partial<SensorDefinition>): SensorDefinition {
  return {
    kind: 'PID',
    code: 'FF',
    name: 'Prueba',
    nameEn: 'Test',
    summary: 'Sensor de prueba para los tests de texto.',
    unit: '°C',
    decode: { type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 1, offset: 0 },
    category: 'Motor',
    min: 0,
    max: 255,
    vizKind: 'line',
    decimals: 0,
    source: 'obd_standard',
    ...overrides
  };
}

const basis = 'criterio de prueba suficientemente largo';

describe('formatNumberEs', () => {
  it('uses a decimal comma, a real minus sign and trims trailing zeros', () => {
    expect(formatNumberEs(12.2)).toBe('12,2');
    expect(formatNumberEs(-10)).toBe('−10');
    expect(formatNumberEs(15)).toBe('15');
    expect(formatNumberEs(0.125)).toBe('0,13');
  });
});

describe('normalRangeText', () => {
  it('high-only warn + danger: normal below the warning, then check and problem limits', () => {
    const d = def({ thresholds: { warnHigh: 105, dangerHigh: 108, basis } });
    expect(normalRangeText(d)).toBe('Por debajo de 105 °C. Revisar desde 105 °C; problema desde 108 °C.');
  });

  it('low-only warn + danger (fuel level)', () => {
    const d = def({ unit: '%', thresholds: { dangerLow: 5, warnLow: 12, basis } });
    expect(normalRangeText(d)).toBe('Por encima de 12 %. Revisar con 12 % o menos; problema con 5 % o menos.');
  });

  it('symmetric both sides collapses to ± (fuel trims)', () => {
    const d = def({ unit: '%', thresholds: { dangerLow: -20, warnLow: -10, warnHigh: 10, dangerHigh: 20, basis } });
    expect(normalRangeText(d)).toBe('Entre −10 % y 10 %. Revisar desde ±10 %; problema desde ±20 %.');
  });

  it('asymmetric both sides lists each side', () => {
    const d = def({ unit: 'V', thresholds: { dangerLow: 11, warnLow: 12, warnHigh: 14, dangerHigh: 15, basis } });
    expect(normalRangeText(d)).toBe('Entre 12 V y 14 V. Revisar con 12 V o menos o desde 14 V; problema con 11 V o menos o desde 15 V.');
  });

  it('warn-only bound gives no problem clause', () => {
    const d = def({ thresholds: { warnHigh: 60, basis } });
    expect(normalRangeText(d)).toBe('Por debajo de 60 °C. Revisar desde 60 °C.');
  });

  it('danger-only bound gives no check clause', () => {
    const d = def({ thresholds: { dangerHigh: 950, basis } });
    expect(normalRangeText(d)).toBe('Por debajo de 950 °C. Problema desde 950 °C.');
  });

  it('voltage profile thresholds come from the chosen alternator profile', () => {
    const d = def({ unit: 'V', thresholds: { profile: 'voltage', basis } });
    for (const profile of Object.values(VOLTAGE_PROFILES)) {
      const b = voltageBands(profile);
      const n = (x: number): string => `${formatNumberEs(x)} V`;
      expect(normalRangeText(d, profile)).toBe(
        `Entre ${n(b.warnLow)} y ${n(b.warnHigh)}. Revisar con ${n(b.warnLow)} o menos o desde ${n(b.warnHigh)}; problema con ${n(b.dangerLow)} o menos o desde ${n(b.dangerHigh)}.`
      );
    }
  });

  it('without thresholds falls back to the hand-written typical value', () => {
    expect(normalRangeText(def({ unit: 'rpm', typical: 'Al ralentí, unas 700-900 rpm.' }))).toBe('Al ralentí, unas 700-900 rpm.');
  });

  it('without thresholds nor typical says nothing rather than invent a range', () => {
    expect(normalRangeText(def({}))).toBeUndefined();
  });

  it('thresholds win over typical (the generated text is the source of truth)', () => {
    const d = def({ typical: 'texto a mano', thresholds: { warnHigh: 60, basis } });
    expect(normalRangeText(d)).toBe('Por debajo de 60 °C. Revisar desde 60 °C.');
  });

  it('produces text for every catalog entry with thresholds, and never "undefined"/"NaN"', () => {
    for (const entry of catalogIndex().values()) {
      const text = normalRangeText(entry);
      if (entry.thresholds) expect(text).toBeDefined();
      if (text !== undefined) expect(text).not.toMatch(/undefined|NaN/);
    }
  });
});

describe('sensorSearchText', () => {
  it('contains the Spanish and the English name', () => {
    expect(sensorSearchText(def({ name: 'Régimen motor', nameEn: 'Engine RPM' }))).toBe('Régimen motor Engine RPM');
  });
});
