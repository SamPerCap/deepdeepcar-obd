# SPEC: Pantalla de Ajustes — descubrimiento de PIDs/DIDs real (endpoint + UI)

## Objetivo
Añadir la sección `#ajustes` (nueva ruta hash) que dispara y muestra en vivo un descubrimiento real de PIDs/DIDs contra la centralita — sustituyendo por completo la simulación falsa (`Math.random()`, `setTimeout`) de `ajustes.html` del diseño REVLINK por el `CodeDiscoveryService` ya implementado en SPEC 0017, expuesto por primera vez vía HTTP.

## Problema/Contexto
El diseño exporta `ajustes.html` con un escáner de PIDs 100% simulado en el cliente (genera bytes aleatorios, no habla con ningún backend). Este proyecto ya tiene la lógica de escaneo real construida y testeada (SPEC 0017: `ObdPidScanner`, `UdsDidScanner`, `CodeDiscoveryService.discover()`), ya bindada en `di_container.ts`, pero **sin ningún endpoint HTTP que la exponga todavía**. Esta SPEC cierra ese hueco: expone el servicio por API y conecta la UI real a él, en vez de portar la simulación del diseño.

## Reconciliación de alcance
- El `CodeDiscoveryService.discover()` es una operación potencialmente larga (rango de DIDs configurable, con pacing mínimo entre requests — SPEC 0017 BR1/BR6) que emite progreso vía callback (`onProgress`). Sobre HTTP esto se modela como **arranque asíncrono + polling de estado** (reutiliza el patrón de `polling.js` ya existente, SPEC 0014), NO como Server-Sent Events/WebSocket — mantiene consistencia arquitectónica con el resto de la app y evita introducir un mecanismo de transporte nuevo para una sola pantalla.
- Solo puede haber **un escaneo en curso a la vez** (estado en memoria del proceso backend, sin persistencia adicional) — iniciar un segundo mientras uno corre devuelve 409.
- Esta SPEC puede validarse headless con el `ReplayDeviceConnector` (SPEC 0010) igual que el resto del proyecto; no depende de tener el dongle Vgate físico conectado. La validación con hardware real de `CodeDiscoveryService` (RF-HW1 de SPEC 0017) sigue diferida a una sesión con el coche, sin relación con esta SPEC.

## Requisitos Funcionales

### Backend
- [x] RF1: `POST /api/discovery/start` — inicia un `CodeDiscoveryService.discover()` para el vehículo/ECU por defecto, en background (no bloquea la respuesta HTTP); devuelve `202 { runId }`. Si ya hay un escaneo en curso, devuelve `409 { error: 'discovery already running' }`.
- [x] RF2: `GET /api/discovery/status` — devuelve el snapshot actual: `{ running: boolean, scanned: number, total: number, found: number, report: DiscoveryReport | null }`. El progreso se actualiza a través del `onProgress` callback ya soportado por `CodeDiscoveryService` (SPEC 0017 RF9), acumulado en una variable de estado del módulo de la ruta (no en base de datos).
- [x] RF3: Manejo de errores: si `discover()` rechaza (p. ej. fallo de conector), el siguiente `GET /api/discovery/status` refleja `running: false` y un campo `error` con el mensaje — no debe dejar el estado colgado en `running: true` para siempre.

### Frontend
- [x] RF4: Registrar `ajustes` en `SECTIONS` del router y su enlace en el topnav (ya preparado como placeholder en SPEC 0018).
- [x] RF5: Botón "Iniciar descubrimiento" llama a `POST /api/discovery/start`; mientras `running`, hace polling de `GET /api/discovery/status` (reutiliza `createPoller()` de `polling.js`) y actualiza barra de progreso + log de líneas + tabla de resultados en vivo.
- [x] RF6: Log de peticiones: en vez de simular tramas TX/RX falsas, muestra el progreso real disponible (`scanned`/`total`/`found`) — el diseño mostraba cada trama TX/RX individual, pero el backend no expone ese nivel de detalle por HTTP; se documenta esta reducción de fidelidad (log agregado, no trama a trama) como decisión explícita de esta SPEC, no como omisión accidental.
- [x] RF7: Tabla de PIDs/DIDs descubiertos, poblada desde `report.codes` (`DiscoveredCode[]`) una vez el escaneo termina — código, nombre (si el DID es de los 3 mapeados en `sensor_catalog.js`, muestra su nombre real; si no, "Específico del fabricante"/`—`, igual que el diseño), estado (`SUPPORTED`/`LOCKED`/etc.).
- [x] RF8: Botón "Copiar listado (JSON)" copia `report.codes` real al portapapeles (mismo mecanismo `navigator.clipboard` que el diseño).

## Requisitos No-Funcionales
- El endpoint de arranque no bloquea el event loop de Express mientras el escaneo corre (usa el pacing ya implementado por `UdsDidScanner`, que ya es asíncrono con `await delay(...)`).
- Reutiliza `createPoller()` existente — no crea un segundo mecanismo de polling.
- JSDoc estricto, sin `any`, funciones ≤20 líneas.

## Criterios de Aceptación
- [x] CA1: `POST /api/discovery/start` con el `ReplayDeviceConnector`/mocks de SPEC 0010 devuelve `202` y, tras esperar el pacing configurado, `GET /api/discovery/status` refleja `running: false` y un `report` con códigos — test de integración (discovery_endpoint.test.ts).
- [x] CA2: `POST /api/discovery/start` mientras ya hay un escaneo en curso devuelve `409` sin interrumpir el escaneo activo — test de integración (discovery_endpoint.test.ts).
- [x] CA3: Si `discover()` rechaza (conector mockeado para fallar), `GET /api/discovery/status` posterior refleja `running: false` y `error` con el mensaje, no queda colgado — test de integración (discovery_endpoint.test.ts).
- [x] CA4: La vista `#ajustes` renderiza la tabla de resultados a partir de un `report` de ejemplo (test jsdom sobre la función de render pura — web_settings_render.test.ts).
- [x] CA5: El polling de la UI se detiene automáticamente cuando `running` pasa a `false` (no sigue pidiendo estado indefinidamente) — test unit sobre el wiring de `createPoller` (web_settings_lifecycle.test.ts).
- [x] CA6: "Copiar listado" invoca `navigator.clipboard.writeText` con el JSON de `report.codes` real (test con `navigator.clipboard` mockeado — web_settings_render.test.ts).

## Restricciones Arquitectónicas
- Backend: la ruta HTTP nueva vive en `api/routes/` (nuevo `discovery.ts` o extensión de un router existente), inyecta `CodeDiscoveryService` — NO instancia `ObdPidScanner`/`UdsDidScanner` directamente (DIP, mismo patrón que el resto de rutas).
- El estado en memoria del escaneo en curso vive en el módulo de la ruta (closure), no en `CodeDiscoveryService` (que se mantiene puro respecto a HTTP, reutilizable fuera de Express).
- Front: cero lógica de dominio; solo consumo del API vía `api_client.js` (nuevas funciones `startDiscovery()`/`getDiscoveryStatus()`).

## Archivos Afectados (previsto)
### Backend
- `packages/backend/src/api/routes/discovery.ts` (NUEVO)
- `packages/backend/src/main.ts` o `app.ts` (MODIFICADO — registra el router nuevo)
- `packages/backend/tests/integration/discovery_endpoint.test.ts` (NUEVO)

### Frontend
- `packages/backend/public/js/api_client.js` (MODIFICADO — `startDiscovery()`, `getDiscoveryStatus()`)
- `packages/backend/public/js/app.js` (MODIFICADO — nueva sección `ajustes`)
- `packages/backend/public/index.html` (MODIFICADO — `<section id="ajustes">`)
- `packages/backend/public/js/views/settings.js` (NUEVO)
- `packages/backend/tests/unit/web_settings_render.test.ts` (NUEVO)
- `packages/backend/tests/unit/web_api_client.test.ts` (MODIFICADO — nuevas funciones)

## Dependencias / orden
- Depende de: SPEC 0017 (`CodeDiscoveryService`, ya completo y bindado en DI), SPEC 0010 (`ReplayDeviceConnector` para validar headless), SPEC 0018 (tokens/topnav/enlace preparado), SPEC 0014 (`polling.js`).
- No depende de SPEC 0011 con hardware real — se valida completamente headless.

## Esfuerzo Estimado
- [X] M, en el límite superior (backend + frontend). Wall-clock agentes esperado: ~100-140 min nominal (~20-28 min real según calibración histórica).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 · Especificidad 9 (contratos de endpoint exactos, formato de respuesta, códigos HTTP) · Contexto 9 (explica por qué polling en vez de SSE, por qué se reduce la fidelidad del log) · Accionabilidad 8 · Alcance 7 (toca backend + frontend, en el límite de "M"; si se prefiere más pequeño, podría partirse en "0021a backend endpoint" + "0021b UI", pero se mantiene junto porque el endpoint no tiene valor sin la UI que lo consuma). **Score ≈ 8.2/10 → PASA.**
