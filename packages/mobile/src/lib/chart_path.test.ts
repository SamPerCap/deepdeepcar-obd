import { toSegments, smoothPath, areaPath, downsampleMinMax, gapThreshold, nearestIndex, type Pt } from './chart_path';

/** Extracts the numbers of an SVG path to inspect it. */
function nums(d: string): number[] {
  return (d.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
}

describe('toSegments', () => {
  it('splits on NaN/null and drops non-finite values', () => {
    const s = toSegments([
      { x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: NaN }, { x: 3, y: 4 }, { x: 4, y: null }, { x: 5, y: 6 }, { x: 6, y: 7 }
    ]);
    expect(s).toEqual([
      [{ x: 0, y: 1 }, { x: 1, y: 2 }],
      [{ x: 3, y: 4 }],
      [{ x: 5, y: 6 }, { x: 6, y: 7 }]
    ]);
  });
  it('splits when the x jump exceeds maxGap', () => {
    const s = toSegments([{ x: 0, y: 1 }, { x: 1, y: 1 }, { x: 10, y: 1 }, { x: 11, y: 1 }], 3);
    expect(s).toHaveLength(2);
  });
  it('empty -> []', () => {
    expect(toSegments([])).toEqual([]);
  });
});

describe('smoothPath', () => {
  it('1 point -> no path (drawn as a separate mark)', () => {
    expect(smoothPath([{ x: 1, y: 1 }])).toBe('');
  });
  it('2 points -> straight line', () => {
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 5 }])).toBe('M0 0L10 5');
  });
  it('no overshoot: control points stay within the range of their endpoints', () => {
    const pts: Pt[] = [0, 10, 10, 10, 0, 50, 49, 50, 0].map((y, i) => ({ x: i * 10, y }));
    const d = smoothPath(pts);
    expect(d).not.toMatch(/NaN|Infinity/);
    const segs = d.split('C').slice(1).map(nums);
    expect(segs).toHaveLength(pts.length - 1);
    segs.forEach(([, c1y, , c2y, x, y], i) => {
      const lo = Math.min(pts[i].y, pts[i + 1].y) - 1e-9;
      const hi = Math.max(pts[i].y, pts[i + 1].y) + 1e-9;
      expect(c1y).toBeGreaterThanOrEqual(lo);
      expect(c1y).toBeLessThanOrEqual(hi);
      expect(c2y).toBeGreaterThanOrEqual(lo);
      expect(c2y).toBeLessThanOrEqual(hi);
      expect(x).toBeCloseTo(pts[i + 1].x, 1);
      expect(y).toBeCloseTo(pts[i + 1].y, 1);
    });
  });
  it('passes through the first and last point (faithful to the data)', () => {
    const pts: Pt[] = [3, 7, 1, 9].map((y, i) => ({ x: i * 5, y }));
    const n = nums(smoothPath(pts));
    expect(n.slice(0, 2)).toEqual([0, 3]);
    expect(n.slice(-2)).toEqual([15, 9]);
  });
});

describe('areaPath', () => {
  it('closes against the baseline', () => {
    const d = areaPath([{ x: 0, y: 2 }, { x: 10, y: 4 }], 20);
    expect(d.startsWith('M0 2')).toBe(true);
    expect(d.endsWith('L10 20L0 20Z')).toBe(true);
  });
  it('fewer than 2 points -> empty', () => {
    expect(areaPath([{ x: 0, y: 1 }], 10)).toBe('');
  });
});

describe('downsampleMinMax', () => {
  const series = Array.from({ length: 1000 }, (_, i) => ({ t: i, v: Math.sin(i / 7) * 10 + (i === 503 ? 100 : 0) }));
  it('leaves short series untouched', () => {
    const short = series.slice(0, 50);
    expect(downsampleMinMax(short, 40)).toEqual(short);
  });
  it('reduces to <= 2 * buckets, keeps temporal order, endpoints and peaks', () => {
    const out = downsampleMinMax(series, 100);
    expect(out.length).toBeLessThanOrEqual(200);
    for (let i = 1; i < out.length; i++) expect(out[i].t).toBeGreaterThan(out[i - 1].t);
    const max = Math.max(...series.map((p) => p.v));
    const min = Math.min(...series.map((p) => p.v));
    expect(Math.max(...out.map((p) => p.v))).toBe(max);
    expect(Math.min(...out.map((p) => p.v))).toBe(min);
    expect(out[0].t).toBe(0);
    expect(out[out.length - 1].t).toBe(999);
  });
  it('a bucket without finite values leaves a gap (NaN), does not fill it', () => {
    const withGap = series.map((p) => (p.t >= 400 && p.t < 450 ? { t: p.t, v: NaN } : p));
    const out = downsampleMinMax(withGap, 100);
    expect(out.some((p) => Number.isNaN(p.v))).toBe(true);
  });
});

describe('gapThreshold', () => {
  it('3x the median of the intervals', () => {
    const ts = [0, 250, 500, 750, 1000, 6000, 6250];
    const deltas = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    expect(gapThreshold(ts)).toBe(median * 3);
  });
  it('fewer than 2 times -> Infinity', () => {
    expect(gapThreshold([5])).toBe(Infinity);
  });
});

describe('nearestIndex', () => {
  it('finds the nearest x (ascending order)', () => {
    const xs = [0, 10, 20, 35];
    expect(nearestIndex(xs, 14)).toBe(1);
    expect(nearestIndex(xs, 16)).toBe(2);
    expect(nearestIndex(xs, -5)).toBe(0);
    expect(nearestIndex(xs, 99)).toBe(3);
    expect(nearestIndex([], 3)).toBe(-1);
  });
});
