# Architecture Contract — SPEC 0039: Gauge needle within the canvas

**Architect**: orchestrator (Opus 4.8), 2026-07-30.
**Bug**: 270° `Gauge` with center (100,100), `NEEDLE_LENGTH=70`, in `viewBox="0 0 200 120"` (`Gauge.tsx:40`). At ±135° the tip falls at y≈149.5 > 120 -> it leaves/gets clipped. Fix: extract the geometry into exported pure functions + size the viewBox to contain the sweep.

## §0. Call-site grep (§35/§36)
- `Gauge` is imported ONLY by `components/TelemetryWidgetCard.tsx` and `screens/DashboardScreen.tsx` (pure render `<Gauge value min max unit/>`) — **no changes** (the `GaugeProps` API does not change).
- **No test** asserts gauge dimensions (verified: `viewBox`/`200 120`/`height={120}` do not appear in tests). The `Gauge.test.tsx` tests (smoke, no-data, retheme) use `testID`/colors -> intact.
- New exports (`needleAngleDeg`, `needleTip`, `GAUGE_VIEWBOX`, `GAUGE_GEOMETRY`) are additive.

## §1. Geometry (verified computation)
Needle = `<Line>` from (CX,CY) to (CX, CY−L) inside `<G rotation={θ} origin="CX,CY">`. Clockwise SVG rotation θ -> absolute tip = `(CX + L·sinθ, CY − L·cosθ)`.
- θ=0 -> (100, 30) [up]. θ=+135° -> (149.5, 149.5). θ=−135° -> (50.5, 149.5). θ=±90° -> (170/30, 100).
- Sweep: x∈[30,170], y∈[30,149.5]. **Chosen viewBox**: `minX=0, minY=20, width=200, height=140` -> visible region x[0,200], y[20,160] contains the sweep with margin (tipY max 149.5 < 160; tipY min 30 > 20; tipX ∈[30,170]⊂[0,200]; hub at y[94,106] ⊂ [20,160]).

## §2. `components/Gauge.tsx` (MODIFIED)
Add (exported), reused by the component:
```ts
export const GAUGE_GEOMETRY = { cx: 100, cy: 100, needleLength: 70, arcDeg: 270, startDeg: -135 } as const;
/** SVG viewBox sized to contain the full needle sweep (SPEC 0039). */
export const GAUGE_VIEWBOX = { minX: 0, minY: 20, width: 200, height: 140 } as const;

/** Value -> needle angle (degrees). Clamps to [min,max]; min===max -> startDeg. min->-135, mid->0, max->+135. */
export function needleAngleDeg(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const ratio = max === min ? 0 : (clamped - min) / (max - min);
  return GAUGE_GEOMETRY.startDeg + ratio * GAUGE_GEOMETRY.arcDeg;
}

/** Needle tip in viewBox coords for a value. Always inside GAUGE_VIEWBOX. */
export function needleTip(value: number, min: number, max: number): { x: number; y: number } {
  const { cx, cy, needleLength } = GAUGE_GEOMETRY;
  const rad = (needleAngleDeg(value, min, max) * Math.PI) / 180;
  return { x: cx + needleLength * Math.sin(rad), y: cy - needleLength * Math.cos(rad) };
}
```
In the component:
- `const clamped = hasData ? Math.min(max, Math.max(min, value)) : min;` (kept, for the value+unit TEXT).
- `const angleDeg = needleAngleDeg(clamped, min, max);` (or `needleAngleDeg(value, ...)` — equivalent, both clamp; using `value` is more direct). The `<G rotation={angleDeg}>` stays the same.
- `<Svg width={GAUGE_VIEWBOX.width} height={GAUGE_VIEWBOX.height} viewBox={`${GAUGE_VIEWBOX.minX} ${GAUGE_VIEWBOX.minY} ${GAUGE_VIEWBOX.width} ${GAUGE_VIEWBOX.height}`}>` — replaces `width={200} height={120} viewBox="0 0 200 120"`.
- Hub `<Circle cx={CX} cy={CY} r={6}>`, needle `<Line>`, no-data state (`—`, no needle drawn), token colors, `testID="gauge"`/`gauge-value`, text `${clamped} ${unit}` — ALL intact. Keep `CX`/`CY`/`NEEDLE_LENGTH` as they are (or derive them from `GAUGE_GEOMETRY`; Dev's choice, without changing values).

## §3. `components/Gauge.test.tsx` (MODIFIED — add, keep what exists)
Keep the 3 current describes untouched. Add a geometry describe (SPEC 0039):
- **CA1 — tip inside the viewBox**: for `[min,max]` ∈ {[0,25],[5,16],[0,16383.75],[-40,215]} and `value` ∈ {min, max, (min+max)/2, min−100, max+100}: `const t = needleTip(value,min,max); expect(t.x).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minX); expect(t.x).toBeLessThanOrEqual(GAUGE_VIEWBOX.minX+GAUGE_VIEWBOX.width); expect(t.y).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minY); expect(t.y).toBeLessThanOrEqual(GAUGE_VIEWBOX.minY+GAUGE_VIEWBOX.height);` (use a small epsilon if needed for floating-point rounding, e.g. tolerance 0.001; with 149.5 vs 160 it is not needed).
- **CA2 — angle**: `needleAngleDeg(0,0,10)===-135`; `needleAngleDeg(5,0,10)===0`; `needleAngleDeg(10,0,10)===135`; `needleAngleDeg(-5,0,10)===-135` (clamp); `needleAngleDeg(15,0,10)===135` (clamp); `needleAngleDeg(5,5,5)===-135` (min===max -> startDeg).
- Import `{ needleTip, needleAngleDeg, GAUGE_VIEWBOX }` from `./Gauge`.

## §4. CA -> evidence
- CA1/CA2 -> new geometry tests.
- CA3 -> full mobile suite green (baseline 557/60) + existing Gauge tests intact + `tsc --noEmit` EXIT 0.
- CA4 -> **user manual** (device): needle inside the gauge over the whole range; also closes 0035 CA5. Do NOT mark `[x]` without that verification (§32).

## §5. Limits
- Zero new deps. `GaugeProps` unchanged. Do not touch `TelemetryWidgetCard`/`DashboardScreen` (they only consume). The SVG height change (120->140) affects them visually (somewhat taller gauge) — acceptable, it is the fix.
