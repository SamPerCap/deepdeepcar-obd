import {
  GAUGE_RADIUS,
  GAUGE_CIRC,
  GAUGE_STROKE,
  GAUGE_STATUS_COLOR,
  clamp01,
  gaugeDashoffset,
  gaugeState,
  formatGaugeValue,
  renderGauge,
} from '../../public/js/gauge.js';
import { DISPLAY_META, getDisplayMeta } from '../../public/js/sensor_display_catalog.js';

describe('constants (SPEC 0019 §2)', () => {
  it('GAUGE_RADIUS is 82 and GAUGE_CIRC is the circle circumference', () => {
    expect(GAUGE_RADIUS).toBe(82);
    expect(GAUGE_CIRC).toBeCloseTo(2 * Math.PI * 82, 6);
  });

  it('GAUGE_STROKE maps ok/warn/danger to the documented CSS var tokens', () => {
    expect(GAUGE_STROKE).toEqual({
      ok: 'var(--accent)',
      warn: 'var(--warn)',
      danger: 'var(--danger)',
    });
  });

  it('GAUGE_STATUS_COLOR maps ok/warn/danger to the documented CSS var tokens', () => {
    expect(GAUGE_STATUS_COLOR).toEqual({
      ok: 'var(--success)',
      warn: 'var(--warn)',
      danger: 'var(--danger)',
    });
  });
});

describe('clamp01', () => {
  it('clamps below 0 to 0', () => {
    expect(clamp01(-1)).toBe(0);
  });

  it('clamps above 1 to 1', () => {
    expect(clamp01(2)).toBe(1);
  });

  it('passes through in-range values unchanged', () => {
    expect(clamp01(0.5)).toBe(0.5);
    expect(clamp01(0)).toBe(0);
    expect(clamp01(1)).toBe(1);
  });
});

describe('gaugeDashoffset (SPEC 0019 CA3)', () => {
  it('value/max=0.5 -> half the circumference', () => {
    expect(gaugeDashoffset(15, 30)).toBeCloseTo(GAUGE_CIRC * 0.5, 6);
  });

  it('value=0 -> full circumference (empty arc)', () => {
    expect(gaugeDashoffset(0, 30)).toBe(GAUGE_CIRC);
  });

  it('value=max -> 0 (full arc)', () => {
    expect(gaugeDashoffset(30, 30)).toBe(0);
  });

  it('value>max clamps to 0, never negative', () => {
    expect(gaugeDashoffset(45, 30)).toBe(0);
  });

  it('max<=0 returns the full circumference (empty arc), never NaN', () => {
    expect(gaugeDashoffset(10, 0)).toBe(GAUGE_CIRC);
    expect(gaugeDashoffset(10, -5)).toBe(GAUGE_CIRC);
  });

  it('accepts a custom circ override', () => {
    expect(gaugeDashoffset(5, 10, 100)).toBe(50);
  });
});

describe('gaugeState (SPEC 0019 CA3)', () => {
  const thresholds = DISPLAY_META.IDE00193.thresholds as ReadonlyArray<{
    limit?: number;
    state: string;
    text: string;
  }>;

  it('value below the first limit -> ok', () => {
    expect(gaugeState(thresholds, 15).state).toBe('ok');
  });

  it('value on the inclusive border of the first limit -> ok', () => {
    expect(gaugeState(thresholds, 18).state).toBe('ok');
  });

  it('value between the first and second limit -> warn', () => {
    expect(gaugeState(thresholds, 20).state).toBe('warn');
  });

  it('value on the inclusive border of the second limit -> warn', () => {
    expect(gaugeState(thresholds, 25).state).toBe('warn');
  });

  it('value above every limit -> the catch-all (danger)', () => {
    expect(gaugeState(thresholds, 27).state).toBe('danger');
  });

  it('GAUGE_STROKE resolves the danger color for a catch-all state', () => {
    expect(GAUGE_STROKE[gaugeState(thresholds, 27).state as 'danger']).toBe('var(--danger)');
  });
});

describe('formatGaugeValue (SPEC 0019 §2)', () => {
  it('decimals=0 rounds and formats with the es-ES locale', () => {
    expect(formatGaugeValue({ decimals: 0 } as any, 15.6)).toBe(Math.round(15.6).toLocaleString('es-ES'));
    expect(formatGaugeValue({ decimals: 0 } as any, 15.6)).toBe('16');
  });

  it('decimals=0 with a value large enough to exercise the es-ES thousands separator', () => {
    expect(formatGaugeValue({ decimals: 0 } as any, 1234)).toBe((1234).toLocaleString('es-ES'));
  });

  it('decimals>0 uses toFixed (no locale formatting)', () => {
    expect(formatGaugeValue({ decimals: 1 } as any, 15)).toBe((15).toFixed(1));
    expect(formatGaugeValue({ decimals: 2 } as any, 1.005)).toBe((1.005).toFixed(2));
  });
});

describe('renderGauge (SPEC 0019 CA3, DOM structure)', () => {
  const meta = getDisplayMeta('IDE00193')!;

  it('renders the exact skeleton: .gauge-wrap.small > svg.gauge > track/fill circles + center', () => {
    const wrap = renderGauge(meta, 15);

    expect(wrap.classList.contains('gauge-wrap')).toBe(true);
    expect(wrap.classList.contains('small')).toBe(true);

    const svg = wrap.querySelector('svg.gauge');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('viewBox')).toBe('0 0 200 200');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');

    expect(wrap.querySelector('circle.gauge-track')).not.toBeNull();
    expect(wrap.querySelector('circle.gauge-fill')).not.toBeNull();
    expect(wrap.querySelector('.gauge-center')).not.toBeNull();
  });

  it('sets inline strokeDasharray=GAUGE_CIRC, strokeDashoffset per gaugeDashoffset, stroke per gaugeState (CA3)', () => {
    const wrap = renderGauge(meta, 15);
    const fill = wrap.querySelector('.gauge-fill') as SVGElement & { style: CSSStyleDeclaration };

    expect(fill.style.strokeDasharray).toBe(String(GAUGE_CIRC));
    expect(fill.style.strokeDashoffset).toBe(String(gaugeDashoffset(15, meta.max as number)));
    expect(fill.style.stroke).toBe(
      GAUGE_STROKE[gaugeState(meta.thresholds as any, 15).state as 'ok' | 'warn' | 'danger'],
    );
  });

  it('value/unit/status are set via textContent (data, never innerHTML)', () => {
    const wrap = renderGauge(meta, 15);

    const value = wrap.querySelector('.gauge-value');
    expect(value?.classList.contains('mono')).toBe(true);
    expect(value?.textContent).toBe((15).toFixed(1));

    expect(wrap.querySelector('.gauge-unit')?.textContent).toBe(meta.unit.toUpperCase());
    expect(wrap.querySelector('.gauge-status')?.textContent).toBe('Normal');
  });

  it('a danger-range value colors the fill and status per GAUGE_STROKE/GAUGE_STATUS_COLOR', () => {
    // jsdom's cssstyle validates the `color` property and silently discards `var(...)`
    // values, so `.style.color` (and even the raw `style` attribute) never retains it —
    // unlike `stroke`, which cssstyle has no parser for and stores verbatim. Spy on the
    // CSSStyleDeclaration `color` setter to assert intent instead of DOM-observable state.
    const colorSetter = jest.spyOn(
      window.CSSStyleDeclaration.prototype as unknown as { color: string },
      'color',
      'set',
    );

    const wrap = renderGauge(meta, 27);
    const fill = wrap.querySelector('.gauge-fill') as SVGElement & { style: CSSStyleDeclaration };
    const status = wrap.querySelector('.gauge-status') as HTMLElement;

    expect(fill.style.stroke).toBe('var(--danger)');
    expect(status.textContent).toBe('Crítica');
    // status color for a danger state must be the danger token, not the ok/success one.
    expect(colorSetter).toHaveBeenCalledWith(GAUGE_STATUS_COLOR.danger);

    colorSetter.mockRestore();
  });

  it('value=null renders the no-data state: empty arc, "—" value/status, no color', () => {
    const wrap = renderGauge(meta, null);
    const fill = wrap.querySelector('.gauge-fill') as SVGElement & { style: CSSStyleDeclaration };
    const status = wrap.querySelector('.gauge-status') as HTMLElement;

    expect(fill.style.strokeDashoffset).toBe(String(GAUGE_CIRC));
    expect(wrap.querySelector('.gauge-value')?.textContent).toBe('—');
    expect(status.textContent).toBe('—');
    expect(status.style.color).toBe('');
  });
});
