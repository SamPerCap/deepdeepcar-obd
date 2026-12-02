/**
 * SPEC 0006 (Real-time Dashboard) — Gauge (svg) smoke test.
 *
 * Minimal render-only smoke (CA2's angle proportionality is verified
 * manually per the design doc, not here). Just guards against crashes,
 * including the NaN-guard robustness path called out in D7.
 *
 * SPEC 0026 (§10, §10.1, RF7) — retheme assertions: hub circle fill moves
 * from '#333' to colors.muted, needle stroke from '#2f6fed' to colors.accent.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { Gauge, needleTip, needleAngleDeg, GAUGE_VIEWBOX } from './Gauge';
import { colors } from '@/theme/tokens';

/**
 * react-native-svg serializes `fill`/`stroke` as a packed ARGB int (e.g.
 * `{"type":0,"payload":4278245079}`), not the literal hex string — so a
 * plain `.toContain(hex)` check on the stringified tree never matches SVG
 * color props (unlike RN `View`/`Text` style colors, which stay literal).
 * This mirrors react-native-svg's own internal packing (full opacity).
 */
function toRNSvgColorPayload(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  return ((0xff << 24) | n) >>> 0;
}

describe('Gauge (smoke, CA2)', () => {
  it('renders without crashing for a normal value', () => {
    expect(() => render(<Gauge value={12} min={0} max={25} unit="bar" />)).not.toThrow();
  });

  it('renders without crashing when value is NaN', () => {
    expect(() => render(<Gauge value={NaN} min={0} max={25} unit="bar" />)).not.toThrow();
  });
});

describe('Gauge (estado sin dato — nunca inventa un valor)', () => {
  it('con value real muestra el número y la unidad', () => {
    render(<Gauge value={12} min={0} max={25} unit="bar" />);
    expect(screen.getByTestId('gauge-value')).toHaveTextContent('12 bar');
  });

  it('con value null muestra "—", NO el mínimo del rango (bug del "5 bar" desconectado)', () => {
    render(<Gauge value={null} min={5} max={16} unit="bar" />);
    const text = screen.getByTestId('gauge-value');
    expect(text).toHaveTextContent('—');
    expect(text).not.toHaveTextContent('5');
    expect(text).not.toHaveTextContent('bar');
  });

  it('con value NaN también muestra "—"', () => {
    render(<Gauge value={NaN} min={5} max={16} unit="bar" />);
    expect(screen.getByTestId('gauge-value')).toHaveTextContent('—');
  });

  it('no dibuja la aguja sin dato (solo el hub)', () => {
    const { toJSON: withData } = render(<Gauge value={12} min={0} max={25} unit="bar" />);
    const needleColor = JSON.stringify(withData()).match(/"payload":\d+/g)?.length ?? 0;
    const { toJSON: noData } = render(<Gauge value={null} min={0} max={25} unit="bar" />);
    const noNeedleColors = JSON.stringify(noData()).match(/"payload":\d+/g)?.length ?? 0;
    // Con dato: hub + aguja (2 colores svg). Sin dato: solo hub (1). La aguja desaparece.
    expect(noNeedleColors).toBeLessThan(needleColor);
  });
});

describe('Gauge (SPEC 0026 RF7 — retheme)', () => {
  it('does not render any old-palette hex color (#333, #2f6fed)', () => {
    const { toJSON } = render(<Gauge value={12} min={0} max={25} unit="bar" />);
    const rendered = JSON.stringify(toJSON());

    expect(rendered).not.toContain('#333');
    expect(rendered).not.toContain('#2f6fed');
  });

  it('uses colors.accent (needle) and colors.muted (hub) from the token set', () => {
    const { toJSON } = render(<Gauge value={12} min={0} max={25} unit="bar" />);
    const rendered = JSON.stringify(toJSON());

    expect(rendered).toContain(`"payload":${toRNSvgColorPayload(colors.accent)}`);
    expect(rendered).toContain(`"payload":${toRNSvgColorPayload(colors.muted)}`);
  });
});

describe('Gauge geometry (SPEC 0039 — needle tip stays inside the viewBox)', () => {
  const RANGES: Array<[number, number]> = [
    [0, 25],
    [5, 16],
    [0, 16383.75],
    [-40, 215]
  ];

  describe('CA1 — needleTip(value, min, max) is always within GAUGE_VIEWBOX', () => {
    for (const [min, max] of RANGES) {
      const mid = (min + max) / 2;
      const values = [min, max, mid, min - 100, max + 100];

      for (const value of values) {
        it(`stays inside the viewBox for range [${min}, ${max}], value=${value}`, () => {
          const t = needleTip(value, min, max);

          expect(t.x).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minX);
          expect(t.x).toBeLessThanOrEqual(GAUGE_VIEWBOX.minX + GAUGE_VIEWBOX.width);
          expect(t.y).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minY);
          expect(t.y).toBeLessThanOrEqual(GAUGE_VIEWBOX.minY + GAUGE_VIEWBOX.height);
        });
      }
    }
  });

  describe('CA2 — needleAngleDeg(value, min, max)', () => {
    it('maps min -> -135deg', () => {
      expect(needleAngleDeg(0, 0, 10)).toBe(-135);
    });

    it('maps the midpoint -> 0deg', () => {
      expect(needleAngleDeg(5, 0, 10)).toBe(0);
    });

    it('maps max -> +135deg', () => {
      expect(needleAngleDeg(10, 0, 10)).toBe(135);
    });

    it('clamps values below min to -135deg', () => {
      expect(needleAngleDeg(-5, 0, 10)).toBe(-135);
    });

    it('clamps values above max to +135deg', () => {
      expect(needleAngleDeg(15, 0, 10)).toBe(135);
    });

    it('returns startDeg when min === max', () => {
      expect(needleAngleDeg(5, 5, 5)).toBe(-135);
    });
  });
});

describe('Gauge (UI paso 8 — zonas, valor y unidad)', () => {
  const th = [
    { limit: 18, state: 'ok' as const, text: 'Normal' },
    { limit: 25, state: 'warn' as const, text: 'Elevada' },
    { state: 'danger' as const, text: 'Critica' }
  ];
  it('dibuja las zonas de aviso y peligro con sus colores de estado', () => {
    const s = JSON.stringify(render(<Gauge value={10} min={0} max={30} unit="bar" thresholds={th} />).toJSON());
    expect(s).toContain(`"payload":${toRNSvgColorPayload(colors.warn)}`);
    expect(s).toContain(`"payload":${toRNSvgColorPayload(colors.danger)}`);
  });
  it('valor en zona de peligro se colorea con danger', () => {
    render(<Gauge value={28} min={0} max={30} unit="bar" thresholds={th} />);
    expect(screen.getByTestId('gauge-value')).toHaveStyle({ color: colors.danger });
  });
  it('fuera de rango: la aguja se recorta pero el texto muestra el valor real', () => {
    render(<Gauge value={40} min={0} max={30} unit="bar" />);
    expect(screen.getByTestId('gauge-value')).toHaveTextContent('40 bar');
  });
  it('redondea a decimales razonables', () => {
    render(<Gauge value={12.3456} min={0} max={25} unit="bar" />);
    expect(screen.getByTestId('gauge-value')).toHaveTextContent('12.3 bar');
  });
  it('etiquetas de minimo y maximo', () => {
    const s = JSON.stringify(render(<Gauge value={1} min={0} max={8000} unit="rpm" />).toJSON());
    expect(s).toContain('"content":"0"');
    expect(s).toContain('"content":"8000"');
  });
});

describe('Gauge (rango con signo)', () => {
  it('el arco de valor nace en 0, no en el minimo', () => {
    const s = JSON.stringify(render(<Gauge value={-2} min={-100} max={100} unit="%" />).toJSON());
    const zero = needleTip(0, -100, 100); // punta a 0 grados -> x = cx
    const arcs = (s.match(/"d":"M[^"]*A80[^"]*"/g) ?? []).filter((d) => !d.includes('A80 80 0 1 1'));
    expect(arcs).toHaveLength(1);
    expect(arcs[0]).toContain(`${zero.x.toFixed(2)} 20.00`);
  });
});
