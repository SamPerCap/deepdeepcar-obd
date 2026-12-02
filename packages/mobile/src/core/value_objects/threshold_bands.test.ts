import { classifyBands, voltageBands, hasAnyBound } from './threshold_bands';
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';

describe('classifyBands (umbrales del catálogo)', () => {
  const coolant = { warnHigh: 105, dangerHigh: 108 };
  const trim = { dangerLow: -20, warnLow: -10, warnHigh: 10, dangerHigh: 20 };

  it('refrigerante a 108 °C es Problema (red), nunca Correcto', () => {
    expect(classifyBands(108, coolant)).toBe('red');
  });

  it('refrigerante 105-107 es Revisar y 90 es Correcto', () => {
    expect(classifyBands(105, coolant)).toBe('amber');
    expect(classifyBands(107, coolant)).toBe('amber');
    expect(classifyBands(90, coolant)).toBe('green');
  });

  it('sin umbrales es No disponible (grey), nunca Correcto', () => {
    expect(classifyBands(50, null)).toBe('grey');
    expect(classifyBands(50, undefined)).toBe('grey');
    expect(classifyBands(50, {})).toBe('grey');
  });

  it('valor no finito es No disponible aunque haya umbrales', () => {
    expect(classifyBands(Number.NaN, coolant)).toBe('grey');
    expect(classifyBands(Number.POSITIVE_INFINITY, coolant)).toBe('grey');
  });

  it('trims: ±10 % Revisar, ±20 % Problema, simétrico', () => {
    expect(classifyBands(0, trim)).toBe('green');
    expect(classifyBands(9.9, trim)).toBe('green');
    expect(classifyBands(10, trim)).toBe('amber');
    expect(classifyBands(-10, trim)).toBe('amber');
    expect(classifyBands(20, trim)).toBe('red');
    expect(classifyBands(-25, trim)).toBe('red');
  });

  it('hasAnyBound distingue bandas vacías', () => {
    expect(hasAnyBound({})).toBe(false);
    expect(hasAnyBound({ warnLow: 1 })).toBe(true);
  });
});

describe('voltageBands (perfil de alternador, P1-5)', () => {
  it('convencional: 12,0 / 12,4 / 14,8 / 15,2', () => {
    expect(voltageBands(VOLTAGE_PROFILES.conventional)).toEqual({ dangerLow: 12.0, warnLow: 12.4, warnHigh: 14.8, dangerHigh: 15.2 });
  });

  it('alternador inteligente: 12,3 V en crucero no es aviso; 15,3 V tampoco', () => {
    const b = voltageBands(VOLTAGE_PROFILES.smart_alternator);
    expect(classifyBands(12.3, b)).toBe('green');
    expect(classifyBands(15.3, b)).toBe('amber');
    expect(classifyBands(15.3, voltageBands(VOLTAGE_PROFILES.conventional))).toBe('red');
  });

  it('bandas ordenadas para todos los perfiles', () => {
    for (const p of Object.values(VOLTAGE_PROFILES)) {
      const b = voltageBands(p);
      expect(b.dangerLow).toBeLessThan(b.warnLow);
      expect(b.warnLow).toBeLessThan(b.warnHigh);
      expect(b.warnHigh).toBeLessThan(b.dangerHigh);
    }
  });
});
