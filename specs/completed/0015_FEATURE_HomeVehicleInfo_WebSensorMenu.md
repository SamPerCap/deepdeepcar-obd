# SPEC: Home / Vehicle Info + Sensor Menu (web desktop)

> **Ampliada 2026-07-07** (petición del usuario tras verificar el shell 0012): se añade (a) el cableado del **chip de modelo `#vehicle-name`** que el shell 0012 ya renderiza en la cabecera con placeholder `<Modelo>`, y (b) la definición del **slot de montaje 3D** (`#vehicle-3d-slot`) como contrato que consumirá la nueva SPEC **0016** (visor 3D three.js). Cambios marcados con **[AMPLIACIÓN 0015]**.

## Objetivo
Página de inicio de **bienvenida** y hub de navegación de la web de escritorio (SPEC 0012): bienvenida + tarjeta de información del vehículo (Seat Ibiza 6F, plataforma MQB A0) + estado de conexión actual + **accesos a las secciones** de la web (Dispositivos, Telemetría) + menú de sensores que, al pulsar uno, navega a la vista Telemetría (SPEC 0014) enfocada en ese sensor ("escanear información → recibir telemetría"). Espejo web de la `HomeScreen` de la app RN (SPEC 0008). Además, es la vista que **provee la fuente única de datos del vehículo** (`vehicle_info.js`) y el **hueco de montaje** donde la SPEC 0016 dibuja el modelo 3D.

## Problema/Contexto
El shell (0012) abre en una vista Home vacía. Igual que en móvil (0008), el usuario quiere una home "completa": bienvenida, info del vehículo y poder **elegir qué sensor escanear**, no aterrizar directo en un dashboard. Es la vista que da coherencia a la navegación entre 0012/0013/0014.

## Reconciliación con el dominio actual (Paso 1 — verificado contra el código real)
- **NO existe endpoint de vehículo**: las rutas reales son `/health`, `/api/devices*`, `/api/sensors/:id/readings`. La info del vehículo (marca/modelo/plataforma) es **estática** hoy — no hay entidad `Vehicle` configurable ni endpoint que la sirva. En móvil (0008 RF1) se resolvió con datos estáticos en la propia pantalla.
- **Estado de conexión**: derivable de `GET /api/devices` (¿hay algún `DeviceDTO` con `status:'connected'`?) o del ping `/health` de 0012. Reutilizar, no inventar endpoint.
- **Catálogo de sensores**: reutilizar `public/js/sensor_catalog.js` de **0014** (los 3 sensores). No duplicar.
- **Sin 3D aquí; slot definido para 0016**: el modelo 3D real en web es la SPEC **0016** (equivalente a cómo 0008 dejó placeholder y 0009 hizo el 3D en móvil). Esta SPEC define el **contenedor de montaje** `<div id="vehicle-3d-slot">` con un **placeholder visual** (imagen/ilustración del coche + etiqueta "Modelo 3D — próximamente") como **contenido de reserva/fallback**. La 0016 monta su canvas dentro de ese slot y oculta el fallback cuando WebGL está disponible; si la 0016 no está presente o WebGL falla, el placeholder permanece visible. El slot es el **único punto de acoplamiento** entre 0015 y 0016.
- **[AMPLIACIÓN 0015] Chip de modelo en la cabecera (0012)**: el shell 0012 ya renderiza `<span id="vehicle-name">&lt;Modelo&gt;</span>` en `index.html` con el placeholder literal `<Modelo>`. Esta SPEC lo cablea: `home.js` (o el arranque) escribe `document.getElementById('vehicle-name').textContent = vehicleInfo.model` desde `vehicle_info.js`. Es una asignación de texto sobre un elemento ya existente — **sin refactor del shell**.

## Decisiones necesarias antes de orquestar (recomendación del redactor; confirmar)
- **D1 — Origen de la info del vehículo**: (recomendado) constante estática en el front (`public/js/vehicle_info.js`) con marca/modelo/plataforma (Seat Ibiza 6F, MQB A0). Alternativa a futuro: endpoint mínimo `GET /api/vehicle` (fuente única) — **diferido**, anotado como dependencia futura. Confirmar.
- **D2 — Origen del estado de conexión**: (recomendado) reutilizar `GET /api/devices` (hay ≥1 `connected` → "Conectado"). Alternativa: el ping `/health` de 0012 (solo dice si el backend vive, no si el dongle está conectado). Recomendado el primero por semántica correcta.

## Requisitos Funcionales
- [x] RF1: La Home muestra bienvenida + tarjeta "Información del vehículo" (marca/modelo Seat Ibiza 6F, plataforma MQB A0) con datos estáticos (D1). *(test: renderVehicleCard, verifica estructura HTML + textos)*
- [x] RF2: La Home muestra el estado de conexión actual derivado de `GET /api/devices` (D2): "Conectado" si hay algún dispositivo `connected`, "Desconectado" en caso contrario. *(tests: isAnyConnected, renderConnectionStatus mock — 6 tests)*
- [ ] RF3: La Home muestra **accesos de navegación a las secciones** de la web (tarjetas/botones a Dispositivos y Telemetría) que llevan a la sección correspondiente vía la navegación del shell (0012). **(verificación manual del usuario)**
- [x] RF4: La Home muestra un menú/lista de los sensores escaneables (los 3 del `sensor_catalog.js` de 0014) con nombre y unidad. *(test: renderSensorMenu, 4 tests para estructura + data-did + name + unit)*
- [ ] RF5: Al pulsar un sensor del menú, navega a la vista Telemetría (0014) enfocada en ese DID (usando la navegación del shell de 0012). **(verificación manual del usuario)** — intención testeable (click + delegated events), pero navegación dentro del shell requiere manual verify
- [x] RF6: Slot de montaje central `<div id="vehicle-3d-slot">` para el modelo del vehículo, con **contenido de reserva** (imagen/ilustración + etiqueta "Modelo 3D — próximamente") visible cuando la 0016 no ha montado nada. El slot y su id son el contrato para la SPEC 0016 (no renombrar sin actualizar 0016). *(test: renderVehicle3dSlot, verifica id/class + fallback label exacta)*
- [ ] RF7: La Home es la vista por defecto al cargar la web (integrada con la navegación de 0012). **(verificación manual del usuario)** — integración con routing del shell
- [x] RF8: **[AMPLIACIÓN 0015]** Al cargar la Home, el chip `#vehicle-name` de la cabecera (shell 0012) se rellena con el modelo real desde `vehicle_info.js` (sustituye el placeholder `<Modelo>`). Si `vehicle_info.js` no aporta modelo, el chip queda oculto (no muestra `<Modelo>` en producción). *(tests: wireVehicleName, 5 tests para texto + ocultamiento + XSS + null-safety)*

## Requisitos No-Funcionales
- Cero dependencias nuevas; JS vanilla. JSDoc. Degradación con gracia: si `GET /api/devices` falla, el estado de conexión muestra "desconocido"/"desconectado" sin romper la home.
- Reutilizar `api_client.js` (0013) y `sensor_catalog.js` (0014); no duplicar.

## Criterios de Aceptación
- [ ] CA1: **(verificación manual del usuario)** La Home renderiza bienvenida + tarjeta de info del vehículo + estado de conexión + placeholder con su etiqueta. *(visual/layout — navegador real)*
- [x] CA2: El menú lista exactamente los 3 sensores del catálogo con su nombre y unidad. *(test con jsdom sobre la función pura de render del menú — 4 tests, 100% coverage)*
- [x] CA2b: **[AMPLIACIÓN 0015]** Dado un `#vehicle-name` en el DOM y un `vehicle_info.js` con `model`, la función de arranque escribe el modelo en el chip; con `model` vacío/ausente, oculta el chip. *(test jsdom sobre wireVehicleName — 5 tests, incluye XSS guard + null safety, 100% coverage)*
- [x] CA2c: **[AMPLIACIÓN 0015]** El render de la Home incluye un `#vehicle-3d-slot` con el contenido de reserva y su etiqueta. *(test jsdom sobre renderVehicle3dSlot — 1 test verifica id/class + fallback label exacta)*
- [ ] CA3: **(verificación manual del usuario)** Pulsar un sensor navega al Dashboard enfocado en ese DID (título/valor corresponden al sensor elegido). *(click + navegación shell)*
- [x] CA4: El estado de conexión refleja "Conectado" cuando `GET /api/devices` incluye ≥1 `connected`, y "Desconectado" cuando no; un fallo del fetch no rompe la home. *(test con fetch mock — 6 tests renderConnectionStatus, null-safety, 100% coverage)*
- [ ] CA5: **(verificación manual del usuario)** Los accesos de navegación (Dispositivos, Telemetría) llevan a la sección correspondiente del shell. *(navegación shell, clicks)*
- [ ] CA6: **(verificación manual del usuario)** Aspecto de la home y visibilidad del placeholder. *(visual/layout — navegador real)*

## Restricciones Arquitectónicas
- **Clean Arch**: consumidor del API; CERO lógica de dominio. Info del vehículo como **dato** (constante), no lógica.
- SRP: `vehicle_info.js` (dato), `views/home.js` (render + navegación), reutiliza `api_client.js` (0013) y `sensor_catalog.js` (0014). Funciones de render puras y ≤20 líneas.
- No duplicar el catálogo de sensores ni el wrapper HTTP; importarlos de sus módulos.

## Archivos Afectados (previsto)
- `packages/backend/public/js/vehicle_info.js` (new) — datos estáticos del vehículo (D1); expone al menos `{ make, model, platform }` (fuente única, consumida por la home, el chip `#vehicle-name` y, a futuro, la 0016)
- `packages/backend/public/js/views/home.js` (new) — render home + estado conexión + menú + navegación + **[AMPLIACIÓN 0015]** cableado del chip `#vehicle-name` + render del `#vehicle-3d-slot` con su fallback
- `packages/backend/public/index.html` (modificar) — sección Home (por defecto) con el `#vehicle-3d-slot`
- `packages/backend/public/css/app.css` (modificar) — estilos de home/card/menú/slot 3D
- `packages/backend/public/assets/` (new, opcional) — imagen/ilustración placeholder del coche (contenido de reserva del slot)
- `packages/backend/tests/unit/web_home_render.test.ts` (new) — menú (3 sensores) + estado conexión (fetch mock) + **[AMPLIACIÓN 0015]** cableado de `#vehicle-name` + presencia del `#vehicle-3d-slot`

## Dependencias / orden
- **Depende de 0012** (shell/nav + chip `#vehicle-name`), **0013** (`api_client.js`) y **0014** (`sensor_catalog.js` + vista Dashboard destino de la navegación). Hacer **última** de la serie web-datos.
- **Provee a 0016**: el `#vehicle-3d-slot` (contrato de montaje) y `vehicle_info.js` (datos del vehículo). La 0016 puede orquestarse en paralelo/después una vez este slot exista; si se hace 0016 antes que 0015, 0016 crea un slot mínimo temporal (documentar en 0016).
- Dependencia futura anotada (no bloqueante): endpoint `GET /api/vehicle` si se quiere info de vehículo dinámica (D1).

## Esfuerzo Estimado
- [ ] **M** (home presentacional + estado conexión + menú + navegación + cableado chip/slot; reutiliza mucho de 0013/0014). Subió de S/M a M por la ampliación (chip `#vehicle-name` + contrato del slot 3D), aunque ambos añadidos son pequeños.
- Wall-clock agentes esperado: ~45-60 min nominal; real probable ~10-15 min (§4.1: ~4-5x menos).

## Notas de calibración prompt-score (autoevaluación del redactor)
- Claridad 8 · Especificidad 9 (endpoints reutilizados verificados; info vehículo estática justificada; contrato `#vehicle-name`/`#vehicle-3d-slot` explícito) · Contexto 8 · Accionabilidad 9 · Alcance 8. **Score ≈ 8.3/10 → PASA.**

## Retrospective

**Status**: Completada (2026-07-07) — verde a la primera, 0 findings. 13º datapoint. **Cierra la serie web-datos 0012→0013→0014→0015.**

**Resumen**: Orquestación M completa (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → Retrospective inline). Contrato exacto persistido; Tests∥Dev encajaron sobre archivos disjuntos **sin desajustes** (20/20 home, 385/385 total). Review, dirigido explícitamente al wiring (LESSONS §12), APROBÓ con 0 findings tras verificar punto por punto el `.catch`→null, el `replaceWith` guardado, el click handler guardado y la ausencia de clobbering del header.

**Reutilización sin duplicar**: consume `api_client.js` (0013, `listDevices` para estado de conexión) y `SENSOR_CATALOG` (0014, menú de sensores) importándolos — ambos FROZEN en el contrato. Fruto de la decisión inicial de orquestar 0013→0014→0015 en orden en vez de fabricar stubs.

**Contrato para 0016**: `#vehicle-3d-slot` (id/clase congelados) + `vehicle_info.js` (fuente única del vehículo) son el único punto de acople para la SPEC 0016 (visor 3D three.js). El fallback del slot ("Modelo 3D — próximamente") permanece visible hasta que 0016 monte su canvas.

**Estimación**: M / ~45-60 min nominal, ~10-15 min real → dentro del rango. Detalle en `docs/RETROSPECTIVE.md` (Feature 0015).

**RF/CA**: RF1/RF2/RF4/RF6/RF8 y CA2/CA2b/CA2c/CA4 verificados por test (`[x]`); RF3/RF5/RF7 y CA1/CA3/CA5/CA6 verificación manual del usuario (`[ ]`; RF5 focus = best-effort, garantía unit sólo el `data-did`).
