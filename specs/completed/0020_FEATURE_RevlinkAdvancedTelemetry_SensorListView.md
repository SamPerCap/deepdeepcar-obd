# SPEC: Pantalla de Telemetría avanzada (lista completa + gráfica ampliada)

## Objetivo
Añadir la sección `#telemetry-advanced` (nueva ruta hash de la SPA) que lista todos los sensores del catálogo con filtro por categoría, botón de anclar/desanclar a la Home, y un modal de gráfica ampliada — replicando `telemetria-avanzada.html` del diseño REVLINK dentro de la arquitectura SPA existente.

## Problema/Contexto
El diseño exporta `telemetria-avanzada.html` como pantalla independiente con: chips de filtro por categoría, lista de filas de sensor (visualización + valor + botón anclar), y un modal de gráfica grande con ejes. Por la decisión de reconciliación de la SPEC 0018, esto se implementa como una nueva sección hash (`#telemetry-advanced`) dentro de `index.html`, no como un archivo HTML suelto.

## Requisitos Funcionales
- [x] RF1: Registrar `telemetry-advanced` en el array `SECTIONS` del router (`js/app.js`) y añadir el enlace correspondiente en el topnav (ya preparado como placeholder en SPEC 0018 RF2).
- [x] RF2: Chips de filtro por categoría, generados dinámicamente desde las categorías presentes en `sensor_display_catalog.js` (SPEC 0019) — "Todos" + una por categoría real. Con el catálogo actual de 3 DIDs esto puede colapsar a 1-2 categorías; el componente no debe asumir un número fijo.
- [x] RF3: Lista de filas de sensor: cada fila muestra categoría, nombre, visualización (`chart.js`/`uplot` para `line`, `gauge.js` para `gauge`, `BooleanIndicator` para `boolean` — todos reutilizados de SPEC 0019, cero duplicación), valor+unidad actual, y botón "Anclar a inicio"/"Anclado ✓"/"Límite alcanzado" según el estado de `loadPinned()`.
- [x] RF4: Botón de anclar/desanclar desde esta vista actualiza el mismo estado (`localStorage`) que el grid de la Home — deben verse sincronizados sin recargar la página si el usuario navega entre `#home` y `#telemetry-advanced` en la misma sesión.
- [x] RF5: Botón "Ampliar" en filas de tipo `line` abre un modal con gráfica grande — reutiliza `chart.js`/`uplot` a mayor tamaño (mismo componente, más ancho/alto), NO reimplementa el dibujo del eje X/Y a mano como hace el diseño.
- [x] RF6: Aplicar los tokens visuales ya migrados en SPEC 0018 (sin trabajo adicional de tokens en esta SPEC).

## Requisitos No-Funcionales
- Reutiliza el 100% de los componentes de visualización de SPEC 0019 — esta SPEC es orquestación/listado, no un motor de gráficas nuevo.
- Responsive: sin scroll horizontal en la matriz de viewports del `DESIGN-MANIFEST.json`.
- Lazy: la vista solo se monta/pinta cuando `#telemetry-advanced` está activa (mismo patrón de dispose-al-salir que el visor 3D, SPEC 0016, para no acumular listeners/intervals si el catálogo crece).

## Criterios de Aceptación
- [x] CA1: Navegar a `#telemetry-advanced` renderiza una fila por cada entrada del catálogo, agrupadas/filtrables por categoría (test jsdom sobre la función de render pura).
- [x] CA2: El filtro "Todos" muestra todas las filas; seleccionar una categoría oculta las que no coinciden (test unit sobre la función `applyFilter` pura, sin necesitar DOM real de navegador).
- [x] CA3: Anclar un sensor desde esta vista y volver a `#home` muestra el widget anclado en el grid (test de integración de estado compartido vía `localStorage`).
- [x] CA4: Con los 3 slots llenos, el botón de anclar de un sensor no anclado muestra "Límite alcanzado" y está deshabilitado.
- [x] CA5: Abrir "Ampliar" en un sensor de tipo `line` monta una instancia de `chart.js`/`uplot` (no dibuja manualmente en `<canvas>`) y `dispose()` la limpia al cerrar el modal — sin fugas de recursos entre aperturas repetidas (mismo patrón de verificación que SPEC 0016 CA3).
- [x] CA6: Salir de `#telemetry-advanced` hacia otra sección limpia listeners/intervals de la vista (sin acumulación si se visita repetidamente).

## Restricciones Arquitectónicas
- Cero lógica de dominio nueva; pura orquestación de presentación sobre catálogos y componentes ya existentes.
- SRP: `views/telemetry_advanced.js` nuevo, separado de `views/home.js` — comparten `sensor_display_catalog.js`/`gauge.js`/`chart.js` por import, no por copia.
- OCP: añadir una categoría o un sensor nuevo al catálogo no debe requerir tocar el código de filtro/render de esta vista.

## Archivos Afectados (previsto)
- `packages/backend/public/js/app.js` (MODIFICADO — nueva sección en `SECTIONS`, mount/dispose)
- `packages/backend/public/index.html` (MODIFICADO — nueva `<section id="telemetry-advanced">`)
- `packages/backend/public/js/views/telemetry_advanced.js` (NUEVO)
- `packages/backend/tests/unit/web_telemetry_advanced_render.test.ts` (NUEVO)
- `packages/backend/tests/unit/web_telemetry_advanced_lifecycle.test.ts` (NUEVO)

## Dependencias / orden
- Depende de: SPEC 0018 (tokens/topnav/enlace preparado), SPEC 0019 (`sensor_display_catalog.js`, `gauge.js`, estado de anclaje compartido).
- No bloquea nada; es la última pantalla puramente visual de la cadena.

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~60-90 min nominal (~12-18 min real según calibración histórica).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 · Especificidad 8 · Contexto 8 (deja explícito qué reutiliza vs qué es nuevo) · Accionabilidad 8 · Alcance 8 (M acotado, depende limpiamente de 0018/0019). **Score ≈ 8.0/10 → PASA.**
