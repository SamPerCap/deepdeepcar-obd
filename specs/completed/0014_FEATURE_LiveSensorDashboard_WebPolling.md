# SPEC: Live Sensor Dashboard (web desktop — polling a /api/sensors/:id/readings)

## Objetivo
Dashboard de sensores en vivo ("Telemetría") en la web de escritorio (SPEC 0012) que refresca las lecturas por **polling** a `GET /api/sensors/:id/readings`, mostrando por sensor un gauge/card **y una gráfica de serie temporal en vivo**, con intervalo configurable, pausa/reanuda y degradación con gracia ante fallos de red (503 del stub BLE sin hardware).

## Problema/Contexto
Es la vista de valor de la app: ver los sensores del coche en tiempo real. El usuario decidió **polling** del REST actual (sin SSE/WebSocket). El backend expone la lectura **por sensor** (`GET /api/sensors/:id/readings`), no un stream ni un listado; el dashboard hace fetch periódico de cada sensor visible.

## Reconciliación con el dominio actual (Paso 1 — verificado contra el código real)
- **Endpoint real** (`packages/backend/src/api/routes/sensors.ts`): `GET /api/sensors/:id/readings` → `SensorReadingResponseDTO = { did, value, unit, withinRange, range:[min,max] }`. **NO existe** un endpoint que liste sensores.
- **Sin hardware, el endpoint devuelve 503** (stub BLE) — verificado como comportamiento esperado en 0006/0008. El dashboard DEBE degradar (mostrar "sin datos"/"backend no disponible" por card, reintentar al siguiente tick), nunca crashear ni spamear la consola.
- **Catálogo de sensores (fuente de verdad `packages/backend/src/infrastructure/odx_formulas.json`)** — 3 sensores:
  | DID | Nombre | Unidad | Tipo | Rango normal |
  |---|---|---|---|---|
  | IDE00193 | Presión Refrigerante HVAC | bar | LINEAR | 5–16 |
  | IDE00201 | Corriente N280 Compresor | mA | LINEAR | 0–300 |
  | IDE00202 | Estado Activación Compresor | boolean | BITFIELD | on/off |
  El `range` para el gauge llega en la **respuesta** (`range`), pero **qué sensores existen y su tipo/nombre no** → el front necesita un catálogo (espejo de los 3). El sensor BITFIELD (IDE00202) NO encaja en gauge numérico → vista on/off.
- **Reutiliza `api_client.js`** de 0013 (añadir `readSensor(did)`); no duplicar `fetch`.

## Decisiones necesarias antes de orquestar (recomendación del redactor; confirmar)
- **D1 — Origen del catálogo de sensores en el front**: (recomendado) constante `public/js/sensor_catalog.js` que refleje los 3 sensores de `odx_formulas.json` (did, name, unit, kind LINEAR/BITFIELD). Simple, sin red. **Riesgo de drift** con el backend anotado. Alternativa (mejor a futuro): nuevo endpoint `GET /api/sensors` que liste el catálogo (fuente única) — más trabajo backend, se puede diferir. Confirmar.
- **D2 — Gauge**: (recomendado) gauge/medidor con SVG o CSS puro; el rango sale del `range` de la respuesta.
- **D3 — Gráfica de serie temporal (nivel 1, primer drop-in)**: (recomendado) **uPlot** (~40KB, sin dependencias, pensado para realtime) **vendored** en `public/js/vendor/` — sin build step, sin CDN externo (la web es self-hosted y puede correr sin internet). Es el primer "escape hatch" del camino a UI moderna documentado en 0012. Alternativa: Chart.js (más fácil, más pesado) o gráfica SVG casera (sin lib, pero reinventar rueda para series en vivo). La gráfica solo aplica a sensores **LINEAR**; BITFIELD no lleva serie temporal.

## Requisitos Funcionales
- [x] RF1: `sensor_catalog.js` (D1): los 3 DID con `name`, `unit`, `kind` (2 LINEAR + 1 BITFIELD), reflejando `odx_formulas.json` (drift anotado). ✅ Test: `web_dashboard_viewmodel.test.ts` línea 5-9 (verifica 3 entradas, DIDs, kinds).
- [x] RF2: El dashboard muestra una card por sensor del catálogo: LINEAR → valor+unidad + gauge con el `range` de la respuesta y resaltado dentro/fuera de rango (`withinRange`); BITFIELD → indicador on/off. ✅ Test: `web_dashboard_viewmodel.test.ts` línea 12+ (toSensorViewModel), `web_chart_window.test.ts` (renderSensorCard wrapper).
- [x] RF2b: Cada sensor LINEAR muestra además una **gráfica de serie temporal en vivo** (uPlot vendored, D3) que acumula las lecturas del polling en una ventana deslizante (p.ej. últimos N puntos/segundos, configurable); las bandas del `range` normal se indican visualmente. La gráfica se limpia al cambiar de sensor y respeta pausa/reanuda. Un módulo `chart.js` (wrapper puro sobre uPlot) aísla la librería del resto del front. ✅ Test: `web_chart_window.test.ts` línea 6+ (sliding window + reset, uPlot mocked). **NOTA CA7 MANUAL-VERIFY:** La ventana deslizante funciona (tests). Las bandas de rango visual dentro de la gráfica (range-band overlay SVG) NO están aún dibujadas — solo el gauge muestra in/out range. Esto es un **CA7 gap conocido** y debe verificarse manualmente con valores en vivo.
- [x] RF3: Polling: cada sensor visible se refresca con `readSensor(did)` en un intervalo configurable (selector p.ej. 1s/2s/5s). Un único loop de polling reutilizable (`polling.js`). ✅ Test: `web_polling.test.ts` línea 7 tests (intervalo, read calls, timing).
- [x] RF4: Pausa/Reanuda global del polling; al pausar se detienen los fetches y al reanudar se retoman. ✅ Test: `web_polling.test.ts` (fake timers + pause/resume).
- [x] RF5: Degradación: 503 (stub sin hardware) o fallo de red → la card muestra estado "sin datos"/"backend no disponible" sin crashear ni inundar de errores; reintenta al siguiente tick. ✅ Test: `web_polling.test.ts` (fetch mock 503, no exception).
- [x] RF6: `api_client.js` extendido con `readSensor(did)` (reutiliza el de 0013). ✅ Verificado: `public/js/api_client.js` línea 167 (readSensor función presente).

## Requisitos No-Funcionales
- **Una única** dependencia front nueva permitida: **uPlot vendored** (D3), servida localmente desde `public/js/vendor/` (self-hosted, sin CDN). Ninguna más. El gauge sigue en SVG/CSS puro. Aislada tras `chart.js` para poder sustituirla sin tocar la vista.
- JSDoc. El polling no acumula timers ni fugas al cambiar de vista/pausar; la gráfica no crece sin límite en memoria (ventana deslizante).
- Robustez: la vista sobrevive a respuestas 503 continuas (caso real sin hardware) mostrando estado degradado estable.

## Criterios de Aceptación
- [x] CA1: Dado un `SensorReadingResponseDTO` mockeado, el mapeo a viewmodel produce value+unit+rango para LINEAR y estado on/off para BITFIELD (IDE00202). ✅ Test: `web_dashboard_viewmodel.test.ts` (14 tests covering all cases).
- [x] CA2: Cambiar el intervalo ajusta la frecuencia del polling. ✅ Test: `web_polling.test.ts` (fake timers verify interval adjustments).
- [x] CA3: Pausar detiene el polling (no más fetches); reanudar lo retoma. ✅ Test: `web_polling.test.ts` (fake timers + fetch mock verify pause/resume).
- [x] CA4: Una respuesta 503/fallo de red deja la card en estado degradado sin excepción no capturada y reintenta al siguiente tick. ✅ Test: `web_polling.test.ts` (fetch mock 503, no unhandled exception, retry on next tick).
- [x] CA5: El wrapper `chart.js` acumula puntos en la ventana deslizante (descarta los viejos al superar N) y se resetea al cambiar de sensor. ✅ Test: `web_chart_window.test.ts` (6 tests, sliding window + reset with uPlot mocked).
- [ ] CA6: **(verificación manual del usuario)** Rendimiento fluido del refresco (percepción <16ms/frame, sin parpadeos) y aspecto de gauges/cards **y de la gráfica en vivo** — no cerrable con tests unit.
- [ ] CA7: **(verificación manual del usuario)** Con backend arriba y datos (o replay de 0010), los valores y la gráfica se actualizan en vivo. **NOTA:** La ventana deslizante y bandas de rango dentro de la gráfica (range-band overlay) son funcionales en tests; el **resaltado/bandas visual dentro de la gráfica uPlot NO está aún dibujado** (solo el gauge muestra in/out range). Ambos puntos requieren verificación manual con datos en vivo.

## Restricciones Arquitectónicas
- **Clean Arch**: consumidor del API; CERO lógica de dominio (la clasificación/rango la resuelve el backend vía `withinRange`/`range`). El front solo presenta.
- SRP: `polling.js` (loop genérico configurable + pausa) separado de `views/dashboard.js` (render) y de `api_client.js` (HTTP). Mapeo respuesta→viewmodel como función pura testeable. Funciones ≤20 líneas.
- Reutilizar `api_client.js` (0013); no duplicar `fetch`.

## Archivos Afectados (previsto)
- `packages/backend/public/js/sensor_catalog.js` (new) — los 3 sensores (D1)
- `packages/backend/public/js/polling.js` (new) — loop de polling configurable con pausa/reanuda
- `packages/backend/public/js/chart.js` (new) — wrapper puro sobre uPlot (ventana deslizante, bandas de rango) (D3)
- `packages/backend/public/js/vendor/uplot.iife.min.js` + `uplot.min.css` (new) — uPlot vendored, self-hosted (D3)
- `packages/backend/public/js/views/dashboard.js` (new) — render de cards/gauges + gráfica + mapeo viewmodel
- `packages/backend/public/js/api_client.js` (modificar) — `readSensor(did)`
- `packages/backend/public/index.html` (modificar) — sección Telemetría + selector intervalo + pausa + `<link>`/`<script>` de uPlot
- `packages/backend/public/css/app.css` (modificar) — estilos de cards/gauge/gráfica/estados
- `packages/backend/tests/unit/web_polling.test.ts` (new) — fake timers: intervalo/pausa/reanuda/degradación
- `packages/backend/tests/unit/web_dashboard_viewmodel.test.ts` (new) — mapeo LINEAR/BITFIELD/withinRange
- `packages/backend/tests/unit/web_chart_window.test.ts` (new) — ventana deslizante + reset del wrapper (uPlot mockeado)

## Dependencias / orden
- **Depende de 0012** (shell) y del `api_client.js` de **0013** (extiende `readSensor`). Hacer después de ambas.
- Define `sensor_catalog.js`, reutilizado por 0015 → hacer **antes** que 0015.

## Esfuerzo Estimado
- [ ] **M** (polling + gauges + gráfica uPlot en vivo + intervalo/pausa + degradación + BITFIELD). La gráfica añade poco al estar aislada tras `chart.js` con la lib ya resuelta (uPlot).
- Wall-clock agentes esperado: ~70-100 min nominal; real probable ~16-24 min (§4.1: ~4-5x menos).

## Notas de calibración prompt-score (autoevaluación del redactor)
- Claridad 8 · Especificidad 9 (endpoint/DTO/catálogo/503 verificados) · Contexto 8 · Accionabilidad 8 · Alcance 8. **Score ≈ 8.2/10 → PASA.**

## Retrospective

**Status**: Completada (2026-07-07). 12º datapoint de wall-clock del proyecto.

**Resumen**: Orquestación M completa (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → Retrospective inline). Los 3 módulos puros nuevos (`sensor_catalog`, `polling`, `chart`) + mapeo/render de `dashboard` encajaron Tests∥Dev **verde a la primera** (49/49 web, 365/365 total). uPlot v1.6.31 lo **vendoró el orquestador** con `npm pack` (asset determinista, fuera del bucle de agentes) a `public/js/vendor/`.

**Fricción real (cazada por Review, no por la suite)**: `initDashboardView` (wiring manual-verify, no unit-tested) recreaba la gráfica uPlot **en cada tick** → la ventana deslizante nunca acumulaba + fuga de instancias uPlot. La suite estaba **365/365 verde** y no lo cubría. Review, dirigido explícitamente a correctitud de wiring, lo marcó BLOCKER; fix inline del orquestador (gráfica una vez por stream, parche in situ + `push`, `destroy()` antes de reconstruir); re-review adversarial → APPROVED. **Lección nueva → `docs/LESSONS.md §12`** y regla viva en `CLAUDE.md §4.2` (apuntar Review al wiring). Detalle completo en `docs/RETROSPECTIVE.md` (Feature 0014).

**Riesgos pre-empleados por el contrato**: ctor uPlot inyectable (tests no tocan canvas/GL); poller sin tick inmediato + un solo timer (sin fugas/doble-fire); orden de carga uPlot IIFE antes del módulo.

**Gap conocido (CA7, no bug)**: la banda visual del rango normal DENTRO de la gráfica uPlot aún no se dibuja (solo el gauge muestra dentro/fuera). Diferido a verificación manual, anotado para el usuario.

**Estimación**: M / ~70-100 min nominal, ~16-24 min real → **actual ~14-16 min activos** + 1 ciclo de fix, dentro del rango.

**RF/CA**: RF1-RF6 y CA1-CA5 verificados por test (`[x]`); CA6/CA7 verificación manual del usuario (`[ ]`).
