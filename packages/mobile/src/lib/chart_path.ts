/**
 * UI paso 8 — rutas SVG de una serie: tramos separados por huecos (NaN o salto de tiempo),
 * curva monotona por tramos (Fritsch-Carlson, sin overshoot), relleno bajo la linea,
 * reduccion min/max para series largas y busqueda del punto mas cercano. Pura.
 */
export interface Pt {
  x: number;
  y: number;
}

/** Parte la serie en tramos de puntos finitos; corta en NaN/null y si el salto en x > maxGap. */
export function toSegments(points: ReadonlyArray<{ x: number; y: number | null }>, maxGap = Infinity): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  for (const p of points) {
    const ok = p.y !== null && Number.isFinite(p.y) && Number.isFinite(p.x);
    if (!ok) {
      if (cur.length) out.push(cur);
      cur = [];
      continue;
    }
    if (cur.length && p.x - cur[cur.length - 1].x > maxGap) {
      out.push(cur);
      cur = [];
    }
    cur.push({ x: p.x, y: p.y as number });
  }
  if (cur.length) out.push(cur);
  return out;
}

const r = (n: number): string => String(Math.round(n * 100) / 100);

/** Pendientes tangentes monotonas (como d3 curveMonotoneX). */
function tangents(pts: Pt[]): number[] {
  const n = pts.length;
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = pts[i + 1].x - pts[i].x;
    s.push(h === 0 ? 0 : (pts[i + 1].y - pts[i].y) / h);
  }
  const t: number[] = new Array(n);
  t[0] = s[0];
  t[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) {
    const s0 = s[i - 1];
    const s1 = s[i];
    if (s0 * s1 <= 0) {
      t[i] = 0;
      continue;
    }
    const h0 = pts[i].x - pts[i - 1].x;
    const h1 = pts[i + 1].x - pts[i].x;
    const p = (s0 * h1 + s1 * h0) / (h0 + h1);
    t[i] = Math.sign(s0) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs(p)) * 2;
    if (Math.abs(t[i]) > Math.min(Math.abs(s0), Math.abs(s1)) * 3) t[i] = Math.sign(s0) * Math.min(Math.abs(s0), Math.abs(s1)) * 3;
  }
  return t;
}

/** Curva suave que pasa por todos los puntos sin inventar picos. 1 punto -> ''; 2 -> recta. */
export function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return '';
  if (pts.length === 2) return `M${r(pts[0].x)} ${r(pts[0].y)}L${r(pts[1].x)} ${r(pts[1].y)}`;
  const t = tangents(pts);
  let d = `M${r(pts[0].x)} ${r(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const h = (b.x - a.x) / 3;
    const lo = Math.min(a.y, b.y);
    const hi = Math.max(a.y, b.y);
    const c1y = Math.min(hi, Math.max(lo, a.y + t[i] * h));
    const c2y = Math.min(hi, Math.max(lo, b.y - t[i + 1] * h));
    d += `C${r(a.x + h)} ${r(c1y)} ${r(b.x - h)} ${r(c2y)} ${r(b.x)} ${r(b.y)}`;
  }
  return d;
}

/** Relleno bajo la curva hasta `baseline` (y en px). Menos de 2 puntos -> ''. */
export function areaPath(pts: Pt[], baseline: number): string {
  const line = smoothPath(pts);
  if (!line) return '';
  return `${line}L${r(pts[pts.length - 1].x)} ${r(baseline)}L${r(pts[0].x)} ${r(baseline)}Z`;
}

export interface TV {
  t: number;
  v: number;
}

/**
 * Reduce una serie larga a <= 2*buckets puntos conservando min y max de cada cubo (los picos
 * no desaparecen), el primero, el ultimo y los huecos (cubo sin finitos -> punto NaN).
 */
export function downsampleMinMax<T extends TV>(points: readonly T[], buckets: number): T[] {
  if (points.length <= buckets * 2 || buckets < 1) return points.slice();
  const size = points.length / buckets;
  const idx: number[] = [];
  const gaps = new Map<number, T>();
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor(b * size);
    const end = Math.min(points.length, Math.floor((b + 1) * size));
    let lo = -1;
    let hi = -1;
    for (let i = start; i < end; i++) {
      const v = points[i].v;
      if (!Number.isFinite(v)) continue;
      if (lo < 0 || v < points[lo].v) lo = i;
      if (hi < 0 || v > points[hi].v) hi = i;
    }
    if (lo < 0) {
      gaps.set(start, { ...points[start], v: NaN });
      idx.push(start);
    } else {
      idx.push(Math.min(lo, hi), Math.max(lo, hi));
    }
  }
  idx.push(0, points.length - 1);
  const uniq = Array.from(new Set(idx)).sort((a, b) => a - b);
  return uniq.map((i) => gaps.get(i) ?? points[i]);
}

/** Umbral de hueco temporal: 3x la mediana de los intervalos. Menos de 2 tiempos -> Infinity. */
export function gapThreshold(ts: readonly number[]): number {
  if (ts.length < 2) return Infinity;
  const d = ts
    .slice(1)
    .map((t, i) => t - ts[i])
    .sort((a, b) => a - b);
  const median = d[Math.floor(d.length / 2)];
  return median > 0 ? median * 3 : Infinity;
}

/** Indice del x mas cercano en una lista ascendente. Vacia -> -1. */
export function nearestIndex(xs: readonly number[], x: number): number {
  if (xs.length === 0) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  return Math.abs(xs[lo] - x) <= Math.abs(xs[hi] - x) ? lo : hi;
}
