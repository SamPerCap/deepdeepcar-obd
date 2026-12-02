import fc from 'fast-check';
import { niceStep, niceTicks, nextDomain, formatTick, finiteExtent, formatClock, formatValue } from './chart_scale';

/** Oracle: a "round" step is m * 10^k with m in {1,2,5}. */
function isNice(step: number): boolean {
  const k = Math.floor(Math.log10(step));
  const m = Math.round((step / 10 ** k) * 1e9) / 1e9;
  return [1, 2, 5, 10].includes(m);
}

function stepOf(t: number[]): number {
  return t[1] - t[0];
}

describe('niceStep', () => {
  it.each([0.013, 0.7, 1, 3, 4.9, 7, 12, 260, 4096])('%p -> step 1/2/5 x 10^n and >= raw', (raw) => {
    const s = niceStep(raw);
    expect(isNice(s)).toBe(true);
    expect(s).toBeGreaterThanOrEqual(raw - 1e-12);
    expect(s).toBeLessThan(raw * 2.5 + 1e-12);
  });
  it('non-finite or <= 0 -> 1', () => {
    expect(niceStep(NaN)).toBe(1);
    expect(niceStep(0)).toBe(1);
    expect(niceStep(-3)).toBe(1);
  });
});

describe('niceTicks', () => {
  it('round, evenly spaced ticks within the domain', () => {
    const t = niceTicks(0, 6500, 5);
    const step = stepOf(t);
    expect(isNice(step)).toBe(true);
    t.forEach((v, i) => {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(6500);
      if (i > 0) expect(v - t[i - 1]).toBeCloseTo(step, 9);
      expect(Math.abs(v / step - Math.round(v / step))).toBeLessThan(1e-9);
    });
    expect(t.length).toBeGreaterThanOrEqual(3);
    expect(t.length).toBeLessThanOrEqual(7);
  });
  it('no floating-point noise (0.1 + 0.2)', () => {
    for (const v of niceTicks(0, 0.6, 7)) expect(String(v).length).toBeLessThanOrEqual(4);
  });
  it('at least 3 ticks even if the round step leaves 2 (50..100 with count 3)', () => {
    const t = niceTicks(50, 100, 3);
    expect(t.length).toBeGreaterThanOrEqual(3);
    expect(isNice(stepOf(t))).toBe(true);
  });
  it('at least 3 round ticks, in any domain and count 2..5', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -10_000, max: 10_000 }), // real sensor domains: no floating-point noise in the oracle
        fc.double({ min: 0.1, max: 1e5, noNaN: true }),
        fc.integer({ min: 2, max: 5 }),
        (lo, span, count) => {
          const t = niceTicks(lo, lo + span, count);
          expect(t.length).toBeGreaterThanOrEqual(3);
          if (t.length > 1) expect(isNice(stepOf(t))).toBe(true);
        }
      )
    );
  });
  it('degenerate or NaN domain -> empty', () => {
    expect(niceTicks(NaN, 5)).toEqual([]);
    expect(niceTicks(3, 3)).toEqual([]);
    expect(niceTicks(5, 1)).toEqual([]);
  });
});

describe('finiteExtent', () => {
  it('ignores NaN/Infinity', () => {
    expect(finiteExtent([3, NaN, -1, Infinity, 7])).toEqual({ min: -1, max: 7 });
  });
  it('no finite values -> null', () => {
    expect(finiteExtent([NaN])).toBeNull();
    expect(finiteExtent([])).toBeNull();
  });
});

describe('nextDomain (hysteresis)', () => {
  it('first domain: contains the data with margin and edges at multiples of the step', () => {
    const d = nextDomain(null, { min: 812, max: 950 })!;
    expect(d.min).toBeLessThan(812);
    expect(d.max).toBeGreaterThan(950);
    const step = stepOf(niceTicks(d.min, d.max));
    expect(Math.abs(d.min / step - Math.round(d.min / step))).toBeLessThan(1e-9);
    expect(Math.abs(d.max / step - Math.round(d.max / step))).toBeLessThan(1e-9);
  });
  it('data inside the previous domain -> the domain does NOT change (does not jump every frame)', () => {
    const d0 = nextDomain(null, { min: 800, max: 950 })!;
    const d1 = nextDomain(d0, { min: 820, max: 930 });
    expect(d1).toBe(d0);
  });
  it('data outside -> expands and contains it', () => {
    const d0 = nextDomain(null, { min: 800, max: 950 })!;
    const d1 = nextDomain(d0, { min: 800, max: 3000 })!;
    expect(d1.max).toBeGreaterThan(3000);
  });
  it('data that fills little of the domain -> shrinks', () => {
    const d0 = nextDomain(null, { min: 0, max: 6000 })!;
    const d1 = nextDomain(d0, { min: 800, max: 850 })!;
    expect(d1.max - d1.min).toBeLessThan((d0.max - d0.min) / 4);
  });
  it('constant value -> non-degenerate domain around the value', () => {
    const d = nextDomain(null, { min: 90, max: 90 })!;
    expect(d.min).toBeLessThan(90);
    expect(d.max).toBeGreaterThan(90);
    const z = nextDomain(null, { min: 0, max: 0 })!;
    expect(z.max).toBeGreaterThan(z.min);
  });
  it('non-negative data: the axis does not go below 0 and does not mirror downwards', () => {
    const d = nextDomain(null, { min: 0, max: 50 })!;
    expect(d.min).toBe(0);
    expect(d.max).toBeGreaterThanOrEqual(50);
    expect(d.max).toBeLessThanOrEqual(100);
  });
  it('hard limits clip the domain', () => {
    const d = nextDomain(null, { min: 2, max: 98 }, { hardMin: 0, hardMax: 100 })!;
    expect(d.min).toBeGreaterThanOrEqual(0);
    expect(d.max).toBeLessThanOrEqual(100);
  });
  it('no data -> keeps the previous one', () => {
    const d0 = nextDomain(null, { min: 1, max: 2 });
    expect(nextDomain(d0, null)).toBe(d0);
    expect(nextDomain(null, null)).toBeNull();
  });
});

describe('formatTick', () => {
  it('decimals according to the step', () => {
    expect(formatTick(2000, 1000)).toBe('2000');
    expect(formatTick(0.5, 0.5)).toBe('0.5');
    expect(formatTick(0.3000000004, 0.1)).toBe('0.3');
    expect(formatTick(12.25, 0.05)).toBe('12.25');
  });
  it('compact thousands with k when the step is >= 1000', () => {
    expect(formatTick(12000, 2000, { compact: true })).toBe('12k');
    expect(formatTick(2500, 500, { compact: true })).toBe('2500');
    expect(formatTick(0, 2000, { compact: true })).toBe('0');
  });
});

describe('formatClock / formatValue', () => {
  it('formatClock', () => {
    expect(formatClock(0)).toBe('0 s');
    expect(formatClock(42_400)).toBe('42 s');
    expect(formatClock(125_000)).toBe('2:05');
    expect(formatClock(NaN)).toBe('0 s');
  });
  it('formatValue according to the range, no trailing zeros', () => {
    expect(formatValue(812.4, 6000)).toBe('812');
    expect(formatValue(12, 25)).toBe('12');
    expect(formatValue(12.345, 25)).toBe('12.3');
    expect(formatValue(14.237, 4)).toBe('14.24');
    expect(formatValue(NaN, 4)).toBe('—');
  });
});
