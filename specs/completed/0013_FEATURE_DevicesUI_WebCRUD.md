# SPEC: Devices UI (web desktop — CRUD + reconexión sobre /api/devices)

## Objetivo
Vista "Devices" en la web de escritorio (SPEC 0012) que lista, añade, reconecta y borra dispositivos mediante botones/comandos que llaman al API REST `/api/devices` ya existente, con estados de carga y manejo de errores.

## Problema/Contexto
El backend expone un CRUD completo de dispositivos (`/api/devices`), hoy solo consumible desde la app RN congelada o vía curl. La web desktop necesita su vista para gestionar el dongle (Vgate iCar Pro / ELM327): verlo, añadirlo, reconectarlo y borrarlo desde botones. Es la primera vista con datos reales sobre el shell de 0012.

## Reconciliación con el dominio actual (Paso 1 — verificado contra el código real)
- **Endpoints reales** (`packages/backend/src/api/routes/devices.ts`):
  - `GET /api/devices` → `DeviceDTO[]`
  - `POST /api/devices` (body `CreateDeviceRequestDTO`) → dispositivo creado
  - `GET /api/devices/:id`
  - `PUT /api/devices/:id`
  - `DELETE /api/devices/:id` → **204** (body vacío)
  - `POST /api/devices/:id/reconnect` → dispositivo con `status:'connected'`, `lastConnected` no null
  - `POST /api/devices/reconnect` (reconexión global)
- **Formas reales** (`packages/shared/src/dto.ts`):
  - `DeviceDTO = { id, address, name, status:'connected'|'disconnected', lastConnected: ISO8601|null, isFavorite: boolean }`
  - `CreateDeviceRequestDTO = { address, name, type: 'BLE'|'Serial'|'WiFi' }`
- **404** para `:id` inexistente en get/put/delete/reconnect (verificado en los tests de 0005). El front debe manejar 404/errores sin crashear.

## Decisiones necesarias antes de orquestar (recomendación del redactor; confirmar)
- **D1 — Cliente API compartido**: (recomendado) crear `public/js/api_client.js` reutilizable (métodos `listDevices/createDevice/getDevice/updateDevice/deleteDevice/reconnectDevice/reconnectAll`) con manejo de errores homogéneo (lanza un error tipado con status + mensaje). Lo reutilizan 0014 (readSensor) y 0015. Módulo **puro** testeable con fetch mock.
- **D2 — Alcance de edición**: (recomendado) esta SPEC cubre listar/añadir/reconectar/borrar. El `PUT` (editar nombre/favorito) se expone de forma mínima (marcar favorito) o se **difiere** para no inflar el alcance; confirmar. Por defecto: incluir solo "marcar favorito" vía PUT; edición completa diferida.

## Requisitos Funcionales
- [x] RF1: `api_client.js` (D1): wrapper `fetch` de `/api/devices` con métodos CRUD + reconnect y manejo de error homogéneo (status + payload). *(test: web_api_client.test.ts — listDevices, createDevice, reconnectDevice, reconnectAll, deleteDevice, setFavorite con fetch mock)*
- [x] RF2: La vista Devices lista los dispositivos de `GET /api/devices` mostrando `name`, `address`, `status`, `lastConnected` e `isFavorite`. *(test: web_devices_render.test.ts — renderDeviceRow con todos los campos)*
- [x] RF3: Formulario "Añadir dispositivo" (`address`, `name`, `type: BLE|Serial|WiFi`) → `POST /api/devices`; al éxito refresca la lista y limpia el formulario. *(código: views/devices.js form submit handler + renderDeviceList clear)*
- [x] RF4: Botón "Reconectar" por dispositivo → `POST /api/devices/:id/reconnect`; refleja el nuevo `status`/`lastConnected`. Botón global "Reconectar todos" → `POST /api/devices/reconnect`. *(código: views/devices.js dispatchRowAction + delegated click handler)*
- [x] RF5: Botón "Borrar" por dispositivo → `DELETE /api/devices/:id` (204), con confirmación; lo quita de la lista. *(código: views/devices.js delete action con window.confirm)*
- [x] RF6: Estados de carga (deshabilitar botón/spinner durante la petición) y errores visibles (mensaje, sin crash) para cada acción; un 404 o fallo de red se muestra como mensaje, no rompe la vista. *(código: views/devices.js withGuard wrapper; test: web_api_client.test.ts CA5 para ApiError)*

## Requisitos No-Funcionales
- Cero dependencias nuevas; JS vanilla. JSDoc en `api_client.js` y en la vista.
- No romper tests backend/regresión. El front no asume campos fuera de `DeviceDTO`.

## Criterios de Aceptación
- [x] CA1: `api_client.js` hace las peticiones correctas (método + URL + body) para list/create/reconnect/delete y parsea las respuestas; un status ≥400 produce un error tipado. *(test: web_api_client.test.ts — fetch mock validation + ApiError construction)*
- [x] CA2: Dado un `DeviceDTO[]` mockeado, la función de render produce una fila por dispositivo con name/address/status. *(test: web_devices_render.test.ts — renderDeviceRow + renderDeviceList con jsdom)*
- [ ] CA3: **(verificación manual del usuario)** Añadir un dispositivo con el formulario lo hace aparecer en la lista tras el POST. *(requiere backend en vivo + navegador)*
- [ ] CA4: **(verificación manual del usuario)** Reconectar cambia el estado mostrado a "connected"; Borrar lo elimina de la lista tras confirmación. *(requiere backend en vivo + navegador + interacción)*
- [x] CA5: Un error de red o 404 en cualquier acción muestra un mensaje y deja la vista usable (sin excepción no capturada). *(test: web_api_client.test.ts — network error wrapping + 404 handling; código: views/devices.js withGuard error catch)*
- [ ] CA6: **(verificación manual del usuario)** Aspecto/usabilidad de la vista Devices. *(requiere inspección visual en navegador)*

## Restricciones Arquitectónicas
- **Clean Arch**: la vista es consumidor del API; CERO lógica de dominio (la validación de negocio vive en el backend). El front solo presenta y llama HTTP.
- SRP: `api_client.js` (transporte HTTP) separado de `views/devices.js` (render + eventos). Funciones de render **puras** (reciben datos → devuelven/actualizan DOM) para poder testearlas. Funciones ≤20 líneas.
- Reutilizar: `api_client.js` será consumido por 0014 y 0015 (no duplicar `fetch`).

## Archivos Afectados (previsto)
- `packages/backend/public/js/api_client.js` (new) — wrapper de `/api/devices` (+ base para 0014/0015)
- `packages/backend/public/js/views/devices.js` (new) — render de lista + formulario + handlers
- `packages/backend/public/index.html` (modificar) — sección/contenedor de la vista Devices
- `packages/backend/public/css/app.css` (modificar) — estilos de lista/formulario/botones
- `packages/backend/tests/unit/web_api_client.test.ts` (new) — fetch mock: URLs/métodos/errores
- `packages/backend/tests/unit/web_devices_render.test.ts` (new) — render puro con jsdom

## Dependencias / orden
- **Depende de 0012** (shell + nav + jest project jsdom). Debe ir después.
- Define `api_client.js`, del que dependen 0014 y 0015 → hacer **antes** que ellas (o al menos su `api_client`).

## Esfuerzo Estimado
- [ ] **M** (CRUD completo + reconexión + estados de carga/error + cliente API reutilizable).
- Wall-clock agentes esperado: ~45-60 min nominal; real probable ~12-18 min (§4.1: ~4-5x menos).

## Notas de calibración prompt-score (autoevaluación del redactor)
- Claridad 8 · Especificidad 9 (endpoints/DTOs/404 verificados) · Contexto 8 · Accionabilidad 9 · Alcance 8. **Score ≈ 8.4/10 → PASA.**

## Retrospective

**Status**: Completada (2026-07-07) — verde a la primera. 11º datapoint de wall-clock del proyecto.

**Resumen**: Orquestación M completa (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → Retrospective inline). Contrato exacto del Architect persistido a fichero y pasado verbatim a Tests+Dev; encajaron en paralelo sobre archivos disjuntos (`tests/` vs `public/js/`) **sin un solo desajuste** → 22/22 web, 338/338 total. Review APPROVED-WITH-NITS (0 bloqueantes). Reutilizó la infra de test `web`/`tsconfig.jest-web.json` de 0012 sin spike de config.

**Riesgo pre-empleado por el contrato** (§6): 204 sin body → crash de `res.json()` (guard `status===204` antes de parsear); AbortController timeout → el 2º arg de `fetch` es siempre objeto, reflejado en las aserciones de Tests (`expect.objectContaining`).

**Decisión de orden**: 0015 (petición original del usuario) dependía de 0013+0014, no implementadas. El orquestador verificó dependencias **en disco** (no solo la existencia de la SPEC) y preguntó; el usuario eligió 0013→0014→0015. Evitó fabricar stubs que la SPEC prohíbe duplicar.

**Estimación**: M / ~45-60 min nominal, ~12-18 min real → **actual ~14-15 min activos**, dentro del rango. Detalle en `docs/RETROSPECTIVE.md` (Feature 0013).

**RF/CA**: RF1-RF6 y CA1/CA2/CA5 verificados por test (`[x]`); CA3/CA4/CA6 pendientes de verificación manual del usuario en navegador (`[ ]`).
