/**
 * UI step 8 — chart scales: round steps and ticks (1, 2, 5 x 10^n), domain that
 * fits the data with margin and hysteresis (does not jump on every reading). Pure, no React.
 */
export interface Domain {
  min: number;
  max: number;
}

export interface Extent {
  min: number;
  max: number;
}

/** Round step m*10^n (m in 1, 2, 5, 10) greater than or equal to `raw`. Invalid input -> 1. */
export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const m = f <= 1 + 1e-9 ? 1 : f <= 2 + 1e-9 ? 2 : f <= 5 + 1e-9 ? 5 : 10;
  return clean(m * base, exp < 0 ? -exp : 0);
}

function decimalsFor(step: number): number {
  return step >= 1 ? 0 : Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
}

function clean(v: number, decimals: number): number {
  const out = Number(v.toFixed(Math.min(20, decimals)));
  return Object.is(out, -0) ? 0 : out;
}

/** Next smaller round step in the 1/2/5 x 10^n series (5 -> 2, 2 -> 1, 1 -> 0.5). */
function smallerNiceStep(step: number): number {
  const k = Math.floor(Math.log10(step) + 1e-9);
  const m = Math.round(step / 10 ** k);
  return m >= 5 ? 2 * 10 ** k : m >= 2 ? 10 ** k : 5 * 10 ** (k - 1);
}

function ticksWithStep(min: number, max: number, step: number): number[] {
  const dec = decimalsFor(step);
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) {
    out.push(clean(v, dec));
    if (out.length > 50) break;
  }
  return out;
}

/** Minimum number of readable ticks on an axis (UI step 8 leftovers: with 120 px and 50..100 only 2 came out). */
export const MIN_TICKS = 3;

/**
 * Round ticks within [min, max] (about `count`, never fewer than MIN_TICKS: if the round step
 * leaves fewer, drops to the next 1/2/5 step). Invalid domain -> [].
 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  let step = niceStep((max - min) / Math.max(1, count - 1));
  let out = ticksWithStep(min, max, step);
  for (let i = 0; out.length < MIN_TICKS && i < 6; i++) {
    step = smallerNiceStep(step);
    out = ticksWithStep(min, max, step);
  }
  return out;
}

/** Min and max of the finite values; none -> null. */
export function finiteExtent(values: readonly number[]): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min === Infinity ? null : { min, max };
}

export interface DomainOptions {
  /** Physical limits of the sensor (e.g. 0..100 %): the domain does not exceed them. */
  hardMin?: number | null;
  hardMax?: number | null;
  /** Relative margin on each side (default 8 % of the data range). */
  padding?: number;
  /** Approximate number of ticks. */
  ticks?: number;
}

/** Target domain: data + margin, with edges at multiples of the round step. */
function targetDomain(e: Extent, o: DomainOptions): Domain {
  const span = e.max - e.min;
  const pad = span > 0 ? span * (o.padding ?? 0.08) : Math.abs(e.max) * 0.05 || 1;
  // Non-negative data (speed, rpm, %): the axis does not go below 0.
  const lo0 = e.min >= 0 ? Math.max(0, e.min - pad) : e.min - pad;
  const hi0 = e.max + pad;
  const count = o.ticks ?? 5;
  let step = niceStep((hi0 - lo0) / (count - 1));
  let lo = lo0;
  let hi = hi0;
  for (let i = 0; i < 4; i++) {
    lo = Math.floor(lo0 / step + 1e-9) * step;
    hi = Math.ceil(hi0 / step - 1e-9) * step;
    const again = niceStep((hi - lo) / (count - 1));
    if (again === step) break;
    step = again;
  }
  const dec = decimalsFor(step);
  lo = clean(lo, dec);
  hi = clean(hi, dec);
  if (o.hardMin != null && Number.isFinite(o.hardMin) && lo < o.hardMin) lo = o.hardMin;
  if (o.hardMax != null && Number.isFinite(o.hardMax) && hi > o.hardMax) hi = o.hardMax;
  if (!(hi > lo)) return { min: lo0, max: hi0 };
  return { min: lo, max: hi };
}

/**
 * Next Y-axis domain with hysteresis: the previous one is kept while the data fits and
 * still fills at least half the range; it expands as soon as the data leaves it and shrinks
 * when the data becomes small. Returns the SAME object if unchanged (memoization).
 */
export function nextDomain(prev: Domain | null, extent: Extent | null, opts: DomainOptions = {}): Domain | null {
  if (!extent) return prev;
  const target = targetDomain(extent, opts);
  if (!prev) return target;
  const inside = extent.min >= prev.min && extent.max <= prev.max;
  const tooBig = target.max - target.min < (prev.max - prev.min) * 0.5;
  if (inside && !tooBig) return prev;
  return target;
}

/** Tick text: decimals according to the step; `compact` uses "k" for exact thousands. */
export function formatTick(v: number, step: number, opts: { compact?: boolean } = {}): string {
  if (opts.compact && v !== 0 && step >= 1000 && Math.abs(v) % 1000 === 0) return `${v / 1000}k`;
  const s = v.toFixed(decimalsFor(step));
  return s === '-0' ? '0' : s.replace(/^-0(\.0+)?$/, '0');
}

/** Compact relative time for the X axis and the tooltip: "m:ss" (or "s s" under a minute). */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 s';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Readable value: decimals according to the range size (no trailing zeros). */
export function formatValue(v: number, span: number): string {
  if (!Number.isFinite(v)) return '—';
  const dec = !Number.isFinite(span) || span <= 0 ? 2 : span >= 100 ? 0 : span >= 10 ? 1 : 2;
  return String(Number(v.toFixed(dec)));
}
