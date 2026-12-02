/** SPEC 0052 — deriva. Oráculos: CUSUM recalculado a mano en el test con su definición; umbrales desde DRIFT_PARAMS. */
import fc from 'fast-check';
import { median, medianAbsoluteDeviation } from 'simple-statistics';
import { analyzeDrift, cusum, DRIFT_PARAMS as P, MIN_SCALE } from './drift_detection';

const baseline = [12.6, 12.62, 12.58, 12.61, 12.59, 12.6, 12.63, 12.57, 12.6, 12.61];
const scaleOf = (b: number[]): number => Math.max(P.madToSigma * medianAbsoluteDeviation(b), MIN_SCALE.restVoltage);

describe('cusum', () => {
  it('coincide con la definición recursiva', () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: -5, max: 5, noNaN: true }), { maxLength: 30 }), (zs) => {
        let sp = 0;
        let sn = 0;
        let up = 0;
        let down = 0;
        for (const z of zs) {
          sp = Math.max(0, sp + z - P.cusumK);
          sn = Math.max(0, sn - z - P.cusumK);
          up = Math.max(up, sp);
          down = Math.max(down, sn);
        }
        expect(cusum(zs)).toEqual({ up, down });
      })
    );
  });
});

describe('analyzeDrift', () => {
  it('sin suficientes puntos → gris', () => {
    expect(analyzeDrift('restVoltage', baseline.slice(0, P.minBaseline)).traffic).toBe('grey');
  });

  it('valor dentro de la línea base → verde', () => {
    expect(analyzeDrift('restVoltage', [...baseline, 12.6]).traffic).toBe('green');
  });

  it('z robusto: ámbar y rojo justo en sus umbrales', () => {
    const m = median(baseline);
    const s = scaleOf(baseline);
    expect(analyzeDrift('restVoltage', [...baseline, m - (P.zAmber + 0.01) * s]).traffic).toBe('amber');
    expect(analyzeDrift('restVoltage', [...baseline, m - (P.zRed + 0.01) * s]).traffic).toBe('red');
    expect(analyzeDrift('restVoltage', [...baseline, m - (P.zRed + 0.01) * s]).message).toMatch(/a la baja/);
  });

  it('deriva lenta: cada punto con z < zAmber, pero CUSUM la detecta', () => {
    const m = median(baseline);
    const s = scaleOf(baseline);
    const slow = Array.from({ length: 6 }, () => m + 1.5 * s); // z = 1.5 → 6 × (1.5 - k) = 6 ≥ h
    const r = analyzeDrift('restVoltage', [...baseline, ...slow]);
    expect(Math.abs(r.z!)).toBeLessThan(P.zAmber);
    expect(r.cusumUp).toBeGreaterThanOrEqual(P.cusumH);
    expect(r.traffic).toBe('amber');
    expect(r.message).toMatch(/sostenida al alza/);
  });

  it('línea base constante: la escala mínima evita falsas alarmas por ruido pequeño', () => {
    const flat = Array.from({ length: 10 }, () => 14.1);
    expect(analyzeDrift('chargeVoltage', [...flat, 14.15]).traffic).toBe('green');
  });

  it('propiedad: una serie constante nunca sale roja ni ámbar', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 120, noNaN: true }), fc.integer({ min: 6, max: 30 }), (v, n) => {
        expect(analyzeDrift('warmCoolantMax', Array.from({ length: n }, () => v)).traffic).toBe('green');
      })
    );
  });
});

describe('línea base adaptativa (P1-7)', () => {
  const summer = Array.from({ length: 10 }, (_, i) => 12.6 + (i % 2 ? 0.01 : -0.01));
  const winter = Array.from({ length: 20 }, (_, i) => 12.3 + (i % 2 ? 0.01 : -0.01));

  it('un cambio de estación antiguo se absorbe: la línea base es la ventana reciente, no los 10 primeros', () => {
    const r = analyzeDrift('restVoltage', [...summer, ...winter]);
    const values = [...summer, ...winter];
    const evalN = P.evalWindow;
    const base = values.slice(values.length - evalN - P.maxBaseline, values.length - evalN);
    expect(r.baselineMedian).toBe(median(base));
    expect(r.traffic).toBe('green');
  });

  it('un salto reciente sigue detectándose', () => {
    const m = median(winter.slice(-P.maxBaseline));
    const s = Math.max(P.madToSigma * medianAbsoluteDeviation(winter.slice(-P.maxBaseline)), MIN_SCALE.restVoltage);
    const r = analyzeDrift('restVoltage', [...summer, ...winter, m - (P.zRed + 0.01) * s]);
    expect(r.traffic).toBe('red');
  });

  it('el CUSUM solo mira la ventana de evaluación (no acumula todo el histórico)', () => {
    const values = [...summer, ...winter];
    const r = analyzeDrift('restVoltage', values);
    const base = values.slice(values.length - P.evalWindow - P.maxBaseline, values.length - P.evalWindow);
    const sc = Math.max(P.madToSigma * medianAbsoluteDeviation(base), MIN_SCALE.restVoltage);
    const zs = values.slice(-P.evalWindow).map((v) => (v - median(base)) / sc);
    expect({ up: r.cusumUp, down: r.cusumDown }).toEqual(cusum(zs));
  });

  it('reanclar: con anchorIndex se ignoran los puntos anteriores (p. ej. tras cambiar la batería)', () => {
    const newBattery = Array.from({ length: 8 }, () => 12.8);
    const values = [...summer, ...newBattery];
    expect(analyzeDrift('restVoltage', values, { anchorIndex: summer.length })).toEqual(analyzeDrift('restVoltage', newBattery));
  });
});
