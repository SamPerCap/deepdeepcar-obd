# SPEC: La aguja del Gauge no debe salirse del lienzo en los extremos del rango

## Objetivo
Que la aguja del `Gauge` de 270° nunca se dibuje fuera del `viewBox` del SVG para ningún valor de `[min, max]` (los fuera de rango ya se clampan), corrigiendo el bug visual reportado en hardware.

## Problema/Contexto
Bug de UI encontrado probando el APK contra hardware real (Vgate + coche, 2026-07-30): en el gauge circular tipo cuentavueltas analógico, **la aguja se sale del gauge**. Es la CA5 (visual) que dejó abierta SPEC 0035.

Causa raíz verificada en `packages/mobile/src/components/Gauge.tsx`:
- La aguja (`NEEDLE_LENGTH = 70`, centro `CX=CY=100`) barre de −135° a +135° (arco de 270°). En los extremos (valores bajos/altos → aguja apuntando hacia abajo, ±135°) la punta cae en `y = CY + 70·cos(45°) ≈ 149.5`.
- Pero el lienzo es `<Svg width={200} height={120} viewBox="0 0 200 120">` (`Gauge.tsx:40`): solo 120 de alto. La parte inferior del barrido (y ≈ 120–150) queda **fuera del viewBox** → la punta se recorta/sale. El valor SÍ se clampa a `[min,max]`; el fallo es puramente que **el lienzo no contiene el barrido completo de la aguja**.

Extensión del barrido (centro 100,100; largo 70): x ∈ [30, 170] (en ±90°), y ∈ [30, 149.5] (arriba en 0°, abajo en ±135°). El viewBox debe contener ese rectángulo.

## Requisitos Funcionales
- [x] RF1: Extraer la geometría de la aguja a funciones puras **exportadas** y reutilizadas por el componente (DRY + testable): el ángulo por valor y la punta de la aguja en coordenadas del viewBox. El componente deja de calcular el ángulo inline y usa la función. **Hecho**: `needleAngleDeg`, `needleTip`, `GAUGE_GEOMETRY`, `GAUGE_VIEWBOX` exportados; el componente usa `needleAngleDeg`.
- [x] RF2: Dimensionar el `viewBox`/tamaño del SVG para **contener el barrido completo** (la punta queda dentro para todo `[min,max]`), conservando el estilo 270° (min→−135°, mid→0°, max→+135°). Exponer las dimensiones del viewBox como constante para poder asertarlas. **Hecho**: `viewBox="0 20 200 140"` (antes `0 0 200 120`); la punta (y máx 149.5) queda dentro de [20,160].
- [x] RF3: Conservar TODO lo demás intacto: hub central, estado sin-dato (`—`, no dibuja aguja), clamp del valor, colores por token (`colors.accent`/`colors.muted`), `testID="gauge"`/`gauge-value`, y el texto valor+unidad. Los tests existentes de `Gauge.test.tsx` (smoke, sin-dato, retheme) siguen verdes sin cambios. **Hecho** (3 describes previos intactos y verdes).

## Requisitos No-Funcionales
- Presentación pura; cero deps nuevas; cero cambios de API pública salvo las nuevas exportaciones de geometría (aditivas). Sistema Revlink intacto.
- El Gauge se usa en `TelemetryWidgetCard` (grid/avanzada) y en `DashboardScreen` (detalle) — el cambio de tamaño del SVG aplica a ambos; verificar que no rompe sus tests.

## Criterios de Aceptación
- [x] CA1: para `value ∈ {min, max, punto medio, y valores fuera de rango (que se clampan)}` sobre varios rangos, la **punta de la aguja queda dentro del viewBox** (test sobre la función de geometría exportada: `0 ≤ tipX ≤ ancho`, `viewBoxMinY ≤ tipY ≤ viewBoxMinY+alto`). **Verificado por test** (20 casos: 4 rangos × 5 valores).
- [x] CA2: el ángulo mapea `min→−135°`, punto medio→`0°`, `max→+135°`, y clampa los valores fuera de `[min,max]` (test). **Verificado por test** (6 casos, incluido min===max).
- [x] CA3: toda la suite mobile sigue verde; `Gauge.test.tsx` existente intacto; typecheck limpio. Grep de consumidores del Gauge (`TelemetryWidgetCard`, `DashboardScreen`) confirmado sin regresión. **Verificado por el orquestador**: 60 suites / 583 tests verdes, `tsc --noEmit` EXIT 0, 92.37% cobertura.
- [ ] CA4 (manual, verificación del usuario): en dispositivo, la aguja se ve **dentro** del gauge en todo el rango (idle y alto), cerrando también 0035 CA5. **PENDIENTE — verificación visual del usuario en el APK nuevo (§32); al confirmarla se cierra también 0035 CA5.**

## Restricciones Arquitectónicas
- Componente de presentación pura; la geometría en funciones puras testeables (SRP). Cero lógica de dominio.

## Archivos Afectados (previsto)
- `packages/mobile/src/components/Gauge.tsx` (MODIFICADO — geometría extraída + viewBox dimensionado)
- `packages/mobile/src/components/Gauge.test.tsx` (MODIFICADO — añade CA1/CA2 de geometría; conserva los existentes)

## Dependencias / orden
- Cierra la CA5 (visual) pendiente de SPEC 0035. Independiente del resto. Trivial y sin riesgo de dominio.

## Esfuerzo Estimado
- [X] S — fix geométrico de un componente + tests de invariante; rango wall-clock de agentes esperado 15-30 min (`docs/LESSONS.md §2`).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (bug con causa raíz cuantificada) · Especificidad 9 (fichero:línea, geometría exacta, extensión del barrido calculada) · Contexto 9 (de dónde viene, qué CA cierra) · Accionabilidad 9 (invariante testeable claro) · Alcance 9 (S mínimo). **Score ≈ 9.0/10 → PASA.**

## Retrospective

**Resultado**: verde a la primera, 0 deltas. Suite 557→583 (+26), typecheck EXIT 0, cobertura 92.37%.

**Origen**: primer bug nacido de la verificación manual del usuario en dispositivo (sesión hardware 2026-07-30, CA5 de 0035). El usuario describió el síntoma ("la aguja se sale del gauge circular") y el orquestador cuantificó la causa (barrido de 270° con punta a y≈149.5 en un viewBox de 120 de alto) ANTES de orquestar → contrato con geometría exacta.

**Decisión de diseño**: extraer la geometría a funciones puras exportadas (`needleAngleDeg`/`needleTip`/`GAUGE_VIEWBOX`) en vez de tocar solo el número mágico del viewBox. Esto convierte un fix visual "no verificable headless" en un **invariante testeable** ("la punta nunca sale del viewBox para todo el rango"), que es la única red antes de la verificación visual manual (§12: wiring/geometría que la suite normal no cubría). El fix del alto (120→140, viewBox `0 20 200 140`) queda blindado por 20 casos de posición + 6 de ángulo.

**Reglas vivas**: ninguna nueva. Confirma "convierte lo visual en un invariante puro testeable cuando puedas" (patrón §12) y right-sizing (feature S orquestada con contrato ligero). Sin nueva entrada en `docs/LESSONS.md`.

**Cierra**: su propia CA4 y, tras la verificación del usuario en el APK nuevo, la CA5 de SPEC 0035 (bug visual del detalle de sensor).
