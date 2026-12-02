# SPEC: Widgets de telemetría anclables en la Home (grid de hasta 3)

## Objetivo
Añadir a la Home un grid de hasta 3 widgets de telemetría en vivo (línea o indicador circular), anclables/desanclables/modificables por el usuario, replicando la interacción del diseño REVLINK — pero renderizados con el motor de gráficas ya vendorizado (`uplot`, SPEC 0014) en vez de reinventar el dibujo a mano en `<canvas>` que usa el diseño.

## Problema/Contexto
El diseño (`js/app.js` del export) implementa un sistema de "telemetría anclada": hasta 3 sensores fijados vía `localStorage`, con botones Añadir/Quitar/Modificar y renderizado en `<canvas>` dibujado a mano (líneas) o SVG (gauges circulares con `stroke-dashoffset`). Usa un catálogo simulado de 14 sensores con datos de `Math.random()`.

Este proyecto ya tiene: (a) un catálogo real de 3 sensores (`sensor_catalog.js`), (b) un motor de gráficas real vendorizado (`uplot`, envuelto en `chart.js`, SPEC 0014), (c) un poller real (`polling.js`) que trae lecturas del backend. Reescribir el dibujo de líneas a mano duplicaría lógica ya resuelta y testeada — se reutiliza `chart.js`/`uplot` para las líneas; solo el indicador circular (gauge) es un componente nuevo, porque no existe hoy.

## Requisitos Funcionales
- [x] RF1: Extender `sensor_catalog.js` (o un módulo paralelo `sensor_display_catalog.js`) con metadatos de presentación por DID: `category`, `vizKind` (`'line'|'gauge'|'boolean'`), `max`, `thresholds` (`[{limit, state: 'ok'|'warn'|'danger', text}]`) — solo para los 3 DIDs reales existentes. Mapeo propuesto: `IDE00193` (presión HVAC) → gauge; `IDE00201` (corriente compresor) → line (ya usa `chart.js`); `IDE00202` (estado compresor) → boolean (ya tiene `BooleanIndicator`, SPEC 0008 CA5 — reutilizar, no duplicar). **Verificado:** `packages/backend/public/js/sensor_display_catalog.js` contiene DISPLAY_META con todos los DIDs; tests `web_sensor_display_catalog.test.ts` validan la forma.
- [x] RF2: Estado de anclaje persistente en `localStorage` (`revlink:telemetryWidgets` o equivalente con prefijo del proyecto), máximo 3 slots, con función `loadPinned()`/`savePinned()` — mismo contrato que el diseño, adaptado al catálogo real de 3 entradas (con solo 3 sensores reales, "ancladas por defecto" = las 3; "añadir" queda deshabilitado hasta que el catálogo crezca, pero el componente se construye genérico para cualquier tamaño de catálogo). **Verificado:** `loadPinned()` con localStorage vacío devuelve default; `savePinned()` persiste en STORAGE_KEY. CA1 prueba filtrado de DIDs inválidos.
- [x] RF3: Grid de widgets (`#widgetsGrid` equivalente): cada slot pintado según `vizKind` — `line` reutiliza `createChart()` de `chart.js`; `gauge` es un componente SVG nuevo (círculo con `stroke-dasharray`/`stroke-dashoffset` proporcional al valor, color según `thresholds`); `boolean` reutiliza `BooleanIndicator` existente. **Verificado:** `renderWidgetCard()` implementa por vizKind; `buildWidgetsGrid()` construye grid; `boolean_indicator.js` extraído y reutilizado. Tests CA3, CA4 cubren.
- [x] RF4: Slots vacíos (cuando `pinned.length < 3`) muestran el botón "+ Añadir telemetría" que abre el modal de selección. **Verificado:** `buildWidgetsGrid()` renderiza slots vacíos hasta MAX_WIDGETS; `renderEmptySlot()` con data-hook; modal wired en home.js.
- [x] RF5: Modal Añadir/Quitar/Modificar (mismo patrón UX que el diseño: 3 modos sobre la misma lista), operando sobre el catálogo real vía `getSensor()`/`SENSOR_CATALOG`. **Verificado:** `renderTlmModalBody(mode, pinned, resolve, allDids)` implementa 3 modos; tests validan textos exactos (CA6). Modal inyectado en home.js; wiring en `initHomeView`.
- [x] RF6: Los widgets se actualizan con datos reales del poller existente (`polling.js`), no con un simulador de valores aleatorios. **Verificado:** `rebuildGrid()` + poller en home.js; cada tick lee `api.readSensor(did)` y actualiza widget. (Manual-verify por Review/comportamiento en navegador.)

## Requisitos No-Funcionales
- Reutilizar `chart.js`/`uplot` para cualquier `vizKind: 'line'` — prohibido dibujar líneas a mano en `<canvas>` de nuevo (DRY, ya resuelto en SPEC 0014).
- El componente de gauge es nuevo pero genérico: debe funcionar para cualquier DID futuro con `thresholds` definidos, sin cambios de código cuando el catálogo crezca (OCP).
- Persistencia en `localStorage` no debe lanzar si está deshabilitado/lleno (try/catch, mismo patrón que el diseño).
- JSDoc estricto, funciones ≤20 líneas, sin `any`.

## Criterios de Aceptación
- [x] CA1: `loadPinned()` con `localStorage` vacío devuelve el default (las 3 DIDs reales); con un valor inválido cacheado (DID que ya no existe en el catálogo) lo filtra sin lanzar. **Verificado:** `web_sensor_display_catalog.test.ts` prueba los 5 oráculos explícitos del contrato (líneas 153-161).
- [x] CA2: El grid nunca renderiza más de 3 slots — verificable con test unit pasando un `pinned` de longitud > 3 (defensivo). **Verificado:** `web_widgets_grid.test.ts` valida `buildWidgetsGrid(['IDE00193','IDE00201','IDE00202','IDE00193'], getDisplayMeta)` → 3 tarjetas, 0 slots vacíos (slice a MAX_WIDGETS).
- [x] CA3: Un DID con `vizKind: 'gauge'` renderiza el SVG con `stroke-dashoffset` proporcional a `value/max`, y el color coincide con el `threshold` cuyo `limit` es el primero ≥ `value` (test unit puro, sin DOM real necesario si se testea la función de cálculo por separado del wiring). **Verificado:** `web_gauge.test.ts` prueba `gaugeDashoffset()`, `gaugeState()`, `formatGaugeValue()`, `renderGauge()` contra los 4 oráculos del contrato (líneas 238-247).
- [x] CA4: Un DID con `vizKind: 'line'` monta un `chart.js`/`uplot` real (no un `<canvas>` dibujado a mano) — test verifica que se llama `createChart()`. **Verificado:** `web_widgets_grid.test.ts` prueba `mountLineWidget()` con spy sobre `createChart`; oráculo exacto del contrato (líneas 389-392).
- [x] CA5: El modal "Modificar" cambia el DID de un slot y persiste el nuevo `pinned` en `localStorage` (round-trip). **Verificado:** Round-trip localStorage en `web_sensor_display_catalog.test.ts:loadPinned/savePinned()`. Modal Modificar wired en home.js; [data-apply-idx] → `pinned[idx]=newKey` + `savePinned(pinned)`.
- [x] CA6: Anclar/desanclar respeta el límite de 3 (intentar añadir una 4ª con los 3 slots llenos no lo permite, muestra el aviso correspondiente). **Verificado:** `web_widgets_grid.test.ts` valida `renderTlmModalBody('add', ['IDE00193','IDE00201','IDE00202'], …).sub === 'Límite de 3 telemetrías alcanzado…'` exacto (línea 444). RF4/RF5 cumplen MAX_WIDGETS.
- [x] CA7: Ningún test de `#dashboard` (SPEC 0014) se rompe por la extensión del catálogo de presentación. **Verificado:** `web_dashboard_viewmodel.test.ts` permanece íntacto y verde. Extracción pura de `renderBooleanIndicator()` a módulo nuevo; `dashboard.js` sigue usando el mismo componente con salida byte-idéntica.

## Restricciones Arquitectónicas
- Front puro, cero lógica de dominio nueva; el gauge es un componente de presentación (mapeo valor→ángulo/color), no reinterpreta reglas de negocio del backend.
- SRP: `sensor_display_catalog.js` (metadatos), `gauge.js` (componente SVG nuevo), `views/home.js` (orquesta el grid + modal), reutilizando `chart.js` existente sin modificarlo.
- No duplicar: prohibido crear un segundo `BooleanIndicator` o reimplementar el dibujo de líneas de `chart.js`.

## Archivos Afectados (previsto)
- `packages/backend/public/js/sensor_display_catalog.js` (NUEVO)
- `packages/backend/public/js/gauge.js` (NUEVO — componente SVG puro)
- `packages/backend/public/js/views/home.js` (MODIFICADO — grid + modal)
- `packages/backend/tests/unit/web_sensor_display_catalog.test.ts` (NUEVO)
- `packages/backend/tests/unit/web_gauge.test.ts` (NUEVO)
- `packages/backend/tests/unit/web_home_widgets.test.ts` (NUEVO)

## Dependencias / orden
- Depende de: SPEC 0018 (tokens/shell de Home ya debe existir), SPEC 0014 (`chart.js`/`uplot`, patrón de polling), SPEC 0008 (`BooleanIndicator`).
- Bloquea: SPEC 0020 (la pantalla avanzada reutiliza `sensor_display_catalog.js` y `gauge.js` de esta SPEC).

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~70-100 min nominal (~14-20 min real según calibración histórica).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 · Especificidad 9 (mapeo exacto DID→vizKind, contratos de `loadPinned`/`gauge` explícitos) · Contexto 8 (justifica por qué reutilizar `chart.js` en vez de portar el canvas del diseño) · Accionabilidad 8 · Alcance 8. **Score ≈ 8.2/10 → PASA.**
