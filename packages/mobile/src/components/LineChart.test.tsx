/**
 * SPEC 0026 (§10, §10.1) — LineChart retheme: the polyline stroke moves from
 * the hardcoded '#2f6fed' to `colors.accent` (theme/tokens.ts). LineChart had
 * no dedicated test file before this SPEC (per contract: "LineChart no tiene
 * test hoy -> NUEVO").
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { LineChart } from './LineChart';
import { colors } from '@/theme/tokens';

/**
 * react-native-svg serializes `stroke`/`fill` as a packed ARGB int (e.g.
 * `{"type":0,"payload":4278245079}`), not the literal hex string — so a
 * plain `.toContain(hex)` check on the stringified tree never matches SVG
 * color props. Same helper as Gauge.test.tsx.
 */
function toRNSvgColorPayload(hex: string): number {
  const n = parseInt(hex.replace('#', ''), 16);
  return ((0xff << 24) | n) >>> 0;
}

describe('LineChart', () => {
  it('renders without crashing for a normal series', () => {
    expect(() => render(<LineChart points={[1, 5, 3, 8]} min={0} max={10} />)).not.toThrow();
  });

  it('renders an empty canvas (no crash) with fewer than 2 points', () => {
    expect(() => render(<LineChart points={[1]} />)).not.toThrow();
    expect(screen.getByTestId('line-chart')).toBeTruthy();
  });
});

describe('LineChart (SPEC 0026 RF7 — retheme)', () => {
  it('uses colors.accent for the polyline stroke, not the old #2f6fed', () => {
    const { toJSON } = render(<LineChart points={[1, 5, 3, 8]} min={0} max={10} />);
    const rendered = JSON.stringify(toJSON());

    expect(rendered).not.toContain('#2f6fed');
    expect(rendered).toContain(`"payload":${toRNSvgColorPayload(colors.accent)}`);
  });
});

describe('LineChart (UI paso 8 — estados, huecos, escala estable, cursor)', () => {
  const svgTexts = (json: unknown): string[] =>
    (JSON.stringify(json).match(/"content":"[^"]*"/g) ?? []).map((m) => m.slice(11, -1));
  const svgPaths = (json: unknown): string[] =>
    (JSON.stringify(json).match(/"d":"[^"]*"/g) ?? []).map((m) => m.slice(5, -1));

  it('sin datos: "Esperando datos" y ninguna ruta', () => {
    const { toJSON } = render(<LineChart points={[]} width={300} />);
    expect(svgTexts(toJSON())).toContain('Esperando datos');
    expect(svgPaths(toJSON())).toHaveLength(0);
  });

  it('NaN e Infinity no llegan nunca al SVG', () => {
    const { toJSON } = render(<LineChart points={[1, NaN, 3, Infinity, 5, 6]} width={300} />);
    expect(JSON.stringify(toJSON())).not.toMatch(/NaN|Infinity/);
  });

  it('un solo punto se dibuja como marca, sin ruta', () => {
    const { toJSON } = render(<LineChart points={[7]} width={300} />);
    const s = JSON.stringify(toJSON());
    expect(s).toContain('"r":"3.5"');
    expect(svgPaths(JSON.parse(s))).toHaveLength(0);
  });

  it('hueco temporal: dos tramos (dos M), no una recta que lo cruce', () => {
    const series = [0, 250, 500, 750, 10_000, 10_250, 10_500].map((tMs, i) => ({ tMs, value: i }));
    const { toJSON } = render(<LineChart series={series} width={300} />);
    const line = svgPaths(toJSON()).find((d) => !d.endsWith('Z'))!;
    expect(line.match(/M/g)).toHaveLength(2);
  });

  it('120 px con datos en 50..100: al menos 3 marcas en el eje', () => {
    const { toJSON } = render(<LineChart points={[52, 70, 88, 99]} width={300} height={120} />);
    const ticks = svgTexts(toJSON()).map(Number).filter(Number.isFinite);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
  });

  it('marcas del eje Y redondas', () => {
    const { toJSON } = render(<LineChart points={[812, 840, 905, 950]} width={300} height={160} />);
    const ticks = svgTexts(toJSON()).map(Number);
    const step = ticks[1] - ticks[0];
    const k = Math.floor(Math.log10(step));
    expect([1, 2, 5]).toContain(Math.round(step / 10 ** k));
    expect(Math.min(...ticks)).toBeLessThanOrEqual(812);
    expect(Math.max(...ticks)).toBeGreaterThanOrEqual(950);
  });

  it('el eje no salta con lecturas que caben en el rango (histeresis)', () => {
    const { rerender, toJSON } = render(<LineChart points={[800, 950]} width={300} height={160} />);
    const before = svgTexts(toJSON());
    rerender(<LineChart points={[800, 950, 900, 820]} width={300} height={160} />);
    const after = svgTexts(toJSON());
    expect(before.length).toBeGreaterThan(1);
    expect(after).toEqual(before);
  });

  it('interactivo: tocar muestra valor y unidad en el cursor', () => {
    const { toJSON } = render(<LineChart points={[1, 2, 3, 4]} width={300} height={160} unit="V" interactive />);
    const touch = screen.getByTestId('line-chart-touch');
    fireEvent(touch, 'responderGrant', { nativeEvent: { locationX: 299 } });
    expect(svgTexts(toJSON())).toContain('4 V');
  });
});
