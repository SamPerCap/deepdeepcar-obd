/** UI step 8 — Gauge geometry: polar points, SVG arcs and threshold zones. Pure. */
import type { GaugeThreshold } from '@/lib/sensor_display_catalog';

export type ZoneState = GaugeThreshold['state'];

export interface GaugeZone {
  from: number;
  to: number;
  state: ZoneState;
}

/** Point at `deg` degrees (0 = top, clockwise) on a circumference. */
export function polar(cx: number, cy: number, radius: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + radius * Math.sin(rad), y: cy - radius * Math.cos(rad) };
}

/** Path of an arc from a0 to a1 degrees (clockwise). Empty or non-finite -> ''. */
export function arcPath(cx: number, cy: number, radius: number, a0: number, a1: number): string {
  if (!Number.isFinite(a0) || !Number.isFinite(a1) || a1 <= a0) return '';
  const a = polar(cx, cy, radius, a0);
  const b = polar(cx, cy, radius, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${radius} ${radius} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

/** Splits [min, max] by the threshold limits (sorted). No thresholds -> []. */
export function gaugeZones(min: number, max: number, thresholds: readonly GaugeThreshold[] | null | undefined): GaugeZone[] {
  if (!thresholds || thresholds.length === 0 || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const out: GaugeZone[] = [];
  let lo = min;
  for (const th of thresholds) {
    const hi = th.limit ?? Infinity;
    const from = Math.max(lo, min);
    const to = Math.min(hi, max);
    if (to > from) out.push({ from, to, state: th.state });
    lo = Math.max(lo, hi);
  }
  return out;
}

/** State of the zone that contains `v` (below -> first, above -> last). */
export function zoneAt(zones: readonly GaugeZone[], v: number): ZoneState | null {
  if (zones.length === 0 || !Number.isFinite(v)) return null;
  if (v < zones[0].from) return zones[0].state;
  for (const z of zones) if (v >= z.from && v < z.to) return z.state;
  return zones[zones.length - 1].state;
}
