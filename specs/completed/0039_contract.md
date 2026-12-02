# Contrato de Arquitectura — SPEC 0039: Aguja del Gauge dentro del lienzo

**Arquitecto**: orquestador (Opus 4.8), 2026-07-30.
**Bug**: `Gauge` 270° con centro (100,100), `NEEDLE_LENGTH=70`, en `viewBox="0 0 200 120"` (`Gauge.tsx:40`). En ±135° la punta cae en y≈149.5 > 120 → se sale/recorta. Fix: extraer geometría a funciones puras exportadas + dimensionar el viewBox para contener el barrido.

## §0. Grep de call-sites (§35/§36)
- `Gauge` lo importan SOLO `components/TelemetryWidgetCard.tsx` y `screens/DashboardScreen.tsx` (render puro `<Gauge value min max unit/>`) — **sin cambios** (la API `GaugeProps` no cambia).
- **Ningún test** asevera dimensiones del gauge (verificado: `viewBox`/`200 120`/`height={120}` no aparecen en tests). Los tests de `Gauge.test.tsx` (smoke, sin-dato, retheme) usan `testID`/colores → intactos.
- Nuevas exportaciones (`needleAngleDeg`, `needleTip`, `GAUGE_VIEWBOX`, `GAUGE_GEOMETRY`) son aditivas.

## §1. Geometría (cálculo verificado)
Aguja = `<Line>` de (CX,CY) a (CX, CY−L) dentro de `<G rotation={θ} origin="CX,CY">`. Rotación SVG horaria θ → punta absoluta = `(CX + L·sinθ, CY − L·cosθ)`.
- θ=0 → (100, 30) [arriba]. θ=+135° → (149.5, 149.5). θ=−135° → (50.5, 149.5). θ=±90° → (170/30, 100).
- Barrido: x∈[30,170], y∈[30,149.5]. **viewBox elegido**: `minX=0, minY=20, width=200, height=140` → región visible x[0,200], y[20,160] contiene el barrido con margen (tipY max 149.5 < 160; tipY min 30 > 20; tipX ∈[30,170]⊂[0,200]; hub en y[94,106] ⊂ [20,160]).

## §2. `components/Gauge.tsx` (MODIFICADO)
Añadir (exportadas), reutilizadas por el componente:
```ts
export const GAUGE_GEOMETRY = { cx: 100, cy: 100, needleLength: 70, arcDeg: 270, startDeg: -135 } as const;
/** viewBox del SVG dimensionado para contener el barrido completo de la aguja (SPEC 0039). */
export const GAUGE_VIEWBOX = { minX: 0, minY: 20, width: 200, height: 140 } as const;

/** Valor -> ángulo de la aguja (grados). Clampa a [min,max]; min===max -> startDeg. min→-135, mid→0, max→+135. */
export function needleAngleDeg(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const ratio = max === min ? 0 : (clamped - min) / (max - min);
  return GAUGE_GEOMETRY.startDeg + ratio * GAUGE_GEOMETRY.arcDeg;
}

/** Punta de la aguja en coords del viewBox para un valor. Siempre dentro de GAUGE_VIEWBOX. */
export function needleTip(value: number, min: number, max: number): { x: number; y: number } {
  const { cx, cy, needleLength } = GAUGE_GEOMETRY;
  const rad = (needleAngleDeg(value, min, max) * Math.PI) / 180;
  return { x: cx + needleLength * Math.sin(rad), y: cy - needleLength * Math.cos(rad) };
}
```
En el componente:
- `const clamped = hasData ? Math.min(max, Math.max(min, value)) : min;` (se conserva, para el TEXTO valor+unidad).
- `const angleDeg = needleAngleDeg(clamped, min, max);` (o `needleAngleDeg(value, ...)` — equivalente, ambos clampan; usar `value` es más directo). El `<G rotation={angleDeg}>` sigo igual.
- `<Svg width={GAUGE_VIEWBOX.width} height={GAUGE_VIEWBOX.height} viewBox={`${GAUGE_VIEWBOX.minX} ${GAUGE_VIEWBOX.minY} ${GAUGE_VIEWBOX.width} ${GAUGE_VIEWBOX.height}`}>` — sustituye el `width={200} height={120} viewBox="0 0 200 120"`.
- Hub `<Circle cx={CX} cy={CY} r={6}>`, needle `<Line>`, estado sin-dato (`—`, no dibuja aguja), colores token, `testID="gauge"`/`gauge-value`, texto `${clamped} ${unit}` — TODO intacto. Mantener `CX`/`CY`/`NEEDLE_LENGTH` como están (o derivarlos de `GAUGE_GEOMETRY`; a elección de Dev, sin cambiar valores).

## §3. `components/Gauge.test.tsx` (MODIFICADO — añadir, conservar lo existente)
Conservar los 3 describe actuales sin tocar. Añadir describe de geometría (SPEC 0039):
- **CA1 — punta dentro del viewBox**: para `[min,max]` ∈ {[0,25],[5,16],[0,16383.75],[-40,215]} y `value` ∈ {min, max, (min+max)/2, min−100, max+100}: `const t = needleTip(value,min,max); expect(t.x).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minX); expect(t.x).toBeLessThanOrEqual(GAUGE_VIEWBOX.minX+GAUGE_VIEWBOX.width); expect(t.y).toBeGreaterThanOrEqual(GAUGE_VIEWBOX.minY); expect(t.y).toBeLessThanOrEqual(GAUGE_VIEWBOX.minY+GAUGE_VIEWBOX.height);` (usar un pequeño epsilon si hace falta por el redondeo flotante, p. ej. tolerancia 0.001; con 149.5 vs 160 no hace falta).
- **CA2 — ángulo**: `needleAngleDeg(0,0,10)===-135`; `needleAngleDeg(5,0,10)===0`; `needleAngleDeg(10,0,10)===135`; `needleAngleDeg(-5,0,10)===-135` (clamp); `needleAngleDeg(15,0,10)===135` (clamp); `needleAngleDeg(5,5,5)===-135` (min===max → startDeg).
- Importar `{ needleTip, needleAngleDeg, GAUGE_VIEWBOX }` de `./Gauge`.

## §4. CA → evidencia
- CA1/CA2 → tests de geometría nuevos.
- CA3 → suite mobile completa verde (baseline 557/60) + tests Gauge existentes intactos + `tsc --noEmit` EXIT 0.
- CA4 → **manual del usuario** (dispositivo): aguja dentro del gauge en todo el rango; cierra también 0035 CA5. NO marcar `[x]` sin esa verificación (§32).

## §5. Límites
- Cero deps nuevas. `GaugeProps` sin cambios. No tocar `TelemetryWidgetCard`/`DashboardScreen` (solo consumen). El cambio de alto del SVG (120→140) los afecta visualmente (gauge algo más alto) — aceptable, es el fix.
