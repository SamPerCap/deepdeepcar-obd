# SPEC: Device Management API & Persistence

## Objetivo
Completar la API REST de gestión de dispositivos: recuperar un device por id, actualizarlo (nombre + favorito), eliminarlo, y reconectar por id — sobre la base ya creada en SPEC 0002.

## Problema/Contexto
SPEC 0002 dejó `POST /api/devices`, `GET /api/devices` (lista ordenada por `lastConnected` DESC) y `POST /api/devices/reconnect` (por address) funcionando y testeados, con `DeviceService` sobre `IDeviceRepository` (implementación por defecto `InMemoryDeviceRepository`). Falta la superficie CRUD por `:id` para que el cliente pueda ver el detalle de un device, renombrarlo/marcarlo favorito, borrarlo y reconectar por id.

## Reconciliación con el dominio actual (añadida en la validación, 2026-07-04)
**Ya implementado en SPEC 0002 — NO reimplementar:**
- RF1 `POST /api/devices` → `DeviceService.createDevice` (CA1 201, CA2 409 duplicado) ✅
- RF2 `GET /api/devices` → `DeviceService.getDevices` ordenado por `lastConnected` DESC (CA3) ✅
- `POST /api/devices/reconnect` (por address en body) + `DeviceService.reconnect` ✅ — se CONSERVA por retrocompatibilidad (sus tests de 0002 siguen verdes).

**Delta real de 0005 (lo único a construir):**
- RF3 `GET /api/devices/:id` — requiere `IDeviceRepository.findById` (no existe).
- RF4 `PUT /api/devices/:id` — nombre (usa `Device.rename()` existente) + **`isFavorite`** (concepto nuevo).
- RF5 `DELETE /api/devices/:id` — requiere `IDeviceRepository.delete` (no existe).
- RF6 `POST /api/devices/:id/reconnect` — variante por id (además de la de address existente).

**Decisiones de alcance confirmadas con el usuario (2026-07-04):**
1. **Repositorio**: se mantiene `InMemoryDeviceRepository` como binding por defecto (tests sin Postgres). El delta = extender `IDeviceRepository` + su impl in-memory con `findById`/`delete`. El adaptador TypeORM real se DIFIERE a su propia SPEC futura.
2. **Favorito**: se añade `isFavorite: boolean` (default `false`) a la entidad `Device`, al `DeviceDTO` (paquete `shared`) y al `PUT`. Como el default es in-memory, **no hay migración de BD** en esta SPEC; se documenta que la columna llega cuando aterrice el repo TypeORM.
3. **Reconnect**: se añade la ruta por `:id` y se conserva la existente por address.

## Requisitos Funcionales
- [x] RF1: POST /api/devices (ya en 0002)
- [x] RF2: GET /api/devices ordenado por lastConnected DESC (ya en 0002)
- [x] RF3: GET /api/devices/:id → device específico (404 si no existe)
- [x] RF4: PUT /api/devices/:id → actualizar name y/o isFavorite
- [x] RF5: DELETE /api/devices/:id → eliminar device (204)
- [x] RF6: POST /api/devices/:id/reconnect → actualizar lastConnected (por id)

## Requisitos No-Funcionales
- Consistencia: mismos patrones que 0002 (router factory con servicio inyectable, errores tipados con `statusCode` mapeados por el middleware existente, DTO en respuestas — nunca la entidad de dominio).
- Testabilidad: sin dependencia de Postgres (repo in-memory).
- Retrocompatibilidad: la ruta `POST /api/devices/reconnect` (address) y sus tests de 0002 siguen intactos.

## Criterios de Aceptación
- [x] CA1: `GET /api/devices/:id` con id existente → 200 + `DeviceDTO`
- [x] CA2: `GET /api/devices/:id` con id inexistente → 404 `{error}`
- [x] CA3: `PUT /api/devices/:id` con `{name}` → 200, nombre actualizado
- [x] CA4: `PUT /api/devices/:id` con `{isFavorite:true}` → 200, favorito actualizado
- [x] CA5: `PUT /api/devices/:id` con payload inválido (name vacío) → 400
- [x] CA6: `DELETE /api/devices/:id` existente → 204 sin body; segundo GET → 404
- [x] CA7: `DELETE /api/devices/:id` inexistente → 404
- [x] CA8: `POST /api/devices/:id/reconnect` → 200, `lastConnected` avanza y `status='connected'`
- [x] CA9: los tests de 0002 (POST/GET/reconnect-by-address) siguen verdes sin cambios

## Restricciones Arquitectónicas
- SOLID: `DeviceService` recibe `IDeviceRepository` (DIP); añadir favorito no cambia la firma del repo salvo los 2 métodos nuevos (findById/delete).
- Clean Arch: `isFavorite` es estado de dominio → vive en la entidad `Device` (core); el DTO (shared) lo expone; la ruta (api) solo traduce HTTP.
- Errores: reutilizar `DeviceNotFoundError` (404) e `InvalidDevicePayloadError` (400) de `core/exceptions/device_errors.ts`. Verificar que llevan `statusCode`; si no, añadirlo (precedente: `parse_error.ts` en 0003).
- No romper 0002: rutas y tests existentes intactos.

## Domain Entities & Value Objects
- `Device` (MODIFICAR): añadir `_isFavorite: boolean` (default false en `create`), getter `isFavorite`, método `setFavorite(value: boolean)` (o incluir en un `update`). `rename()` ya existe.
- `DeviceDTO` (MODIFICAR en `packages/shared`): añadir `isFavorite: boolean`.

## Services Involved
- `DeviceService` (MODIFICAR): añadir `getDevice(id)`, `updateDevice(id, {name?, isFavorite?})`, `deleteDevice(id)`, `reconnectById(id)`. `toDTO` incluye `isFavorite`.
- `IDeviceRepository` (MODIFICAR): añadir `findById(id): Promise<Device|null>` y `delete(id): Promise<void>`.
- `InMemoryDeviceRepository` (MODIFICAR): implementar `findById`/`delete` (indexar también por id, manteniendo el orden por lastConnected en findAll).

## Data Flow
```
GET  /api/devices/:id           → DeviceService.getDevice(id)      → repo.findById → 200 DTO | 404
PUT  /api/devices/:id {name?,isFavorite?} → DeviceService.updateDevice → repo.findById+save → 200 DTO | 400 | 404
DELETE /api/devices/:id         → DeviceService.deleteDevice(id)   → repo.findById+delete → 204 | 404
POST /api/devices/:id/reconnect → DeviceService.reconnectById(id)  → repo.findById + markConnected + save → 200 DTO | 404
```

## Archivos Afectados
- `packages/shared/src/dto.ts` (o donde viva `DeviceDTO`) — add `isFavorite`
- `packages/backend/src/core/entities/device.ts` — add favorite state
- `packages/backend/src/core/interfaces/device_repository.ts` — add findById/delete
- `packages/backend/src/core/exceptions/device_errors.ts` — verificar/añadir statusCode (404/409/400)
- `packages/backend/src/infrastructure/repositories/in_memory_device_repository.ts` — impl findById/delete
- `packages/backend/src/application/services/device_service.ts` — add getDevice/updateDevice/deleteDevice/reconnectById
- `packages/backend/src/api/routes/devices.ts` — add GET/:id, PUT/:id, DELETE/:id, POST/:id/reconnect

## Tests Requeridos
- Unit `DeviceService`: getDevice (ok/404), updateDevice (name, isFavorite, payload inválido→400, id inexistente→404), deleteDevice (ok/404), reconnectById (ok, avanza lastConnected/404).
- Unit `InMemoryDeviceRepository`: findById (hit/miss), delete (elimina, findAll ya no lo devuelve), findAll sigue ordenando por lastConnected DESC.
- Unit `Device`: setFavorite/estado inicial isFavorite=false.
- Integration `devices.ts` (supertest, patrón existente): CA1-CA8 vía HTTP con `DeviceService` sobre `InMemoryDeviceRepository`.
- Regresión: los tests existentes de 0002 (`devices_endpoint.test.ts`) pasan sin modificarse (CA9).

## Esfuerzo Estimado
- [X] S (horas)
- Wall-clock agentes esperado: ~40-70 min (delta pequeño, sin DB, contratos claros).

## Retrospective
_(Completada por Agente Retrospective post-implementación)_

**Secuencia y modelos**: Sync-Check (nuevo, Paso 0) → Architect (Opus 4.8) → Tests (Sonnet 5) + Dev (Opus 4.8) en paralelo → verificación del orquestador → Review (Sonnet 5) → Docs (Haiku 4.5) → Retrospective (Sonnet 5). Orquestador: Fable 5 (solo main loop). Wall-clock agentes ≈ Architect ~2.7min + Tests ~1.2min + Dev ~1.2min (paralelo) + Review ~1.3min + Docs ~2.8min → ~9 min de agentes activos + fixes menores del orquestador.

### Qué salió mal
- **Un test rojo por flakiness de timing no mitigada**: `in_memory_device_repository.test.ts` (ordering DESC) usó `new Date()` real en 3 llamadas a `markConnected()` que cayeron en el mismo milisegundo, haciendo el orden no determinista. El diseño del Arquitecto (§5) ya anticipaba explícitamente este riesgo y prescribía fake timers como mitigación — Tests no la aplicó. El orquestador lo corrigió con `jest.useFakeTimers()` + `setSystemTime()`. Es la misma familia de lección que "aplicar el plan B ya prescrito" (SPEC 0003, sobre DI), pero aplicada a mitigaciones de flakiness: cuando el diseño marca un riesgo temporal con solución ya indicada, Tests debe aplicarla proactivamente, no dejar el timing al azar.
- **SPEC de backlog delgada y parcialmente redundante con trabajo ya completado**: 0005 tal cual escrita puntuó 5.5/10 en prompt-score porque RF1/RF2/RF6-parcial ya existían de 0002. Es un problema de autoría de SPEC en backlog, no de la orquestación en sí — el Paso 1 de reconciliación lo detectó antes de gastar agentes reconstruyendo código funcionando.
- **Asimetría editorial en `docs/index.html`**: 0005 se plegó dentro de la tabla de "Especificaciones" sin sección/nav dedicada, mientras 0002/0003/0004 tienen cada una su propia sección + entrada en el nav lateral. Los datos son correctos, pero la convención quedó implícita y Docs (Haiku) improvisó sin criterio explícito.

### Qué se puede mejorar/optimizar
- Prompt de Tests: añadir instrucción explícita de aplicar cualquier mitigación de flakiness que el diseño del Arquitecto prescriba (fake timers, seeds fijas, etc.) en vez de dejarlo a discreción del agente — ver acción aplicada abajo.
- Antes de validar una SPEC de backlog con solapamiento probable con specs previas, sería útil un chequeo rápido (grep de nombres de rutas/servicios citados contra `specs/completed/`) para anticipar el score bajo antes de invocar `/prompt-score` — no se aplica automáticamente aquí por ser de impacto medio en el flujo de validación, se deja señalado.
- Convención de `docs/index.html` para features-delta (que solo extienden una SPEC previa sin agregar superficie nueva grande): decidir explícitamente si merecen sección propia o alcanza con una fila en la tabla de especificaciones — ver acción aplicada abajo (se optó por: fila en tabla + mención en el nav de la sección padre, no sección independiente).

### Precisión de estimación (4º datapoint)
- Estimado: S (horas) / ~40-70 min wall-clock de agentes — **Real: ~9 min de agentes activos** (~5x por debajo).
- Con este dato ya hay 4 datapoints acumulados: 0001 (~90-120 est. → ~100 real, alineado), 0004 (~100-120 est. → ~28 real, ~4x debajo), 0003 (~120-150 est. → ~17 real, ~5x debajo), 0005 (~40-70 est. → ~9 real, ~5x debajo). 3 de 4 consistentemente ~4-5x por debajo del rango estimado; solo 0001 (la primera feature, sin diseño de Arquitecto previo como referencia) quedó alineada. Se considera evidencia suficiente para matizar (no imponer como regla rígida) la guía de estimación de wall-clock — aplicado en CLAUDE.md §4.1 (ver "Acción sobre CLAUDE.md" abajo).

### Patrones para skill reutilizable
- `flakiness-mitigation-from-design`: cuando el Arquitecto anticipa un riesgo de no-determinismo temporal (timestamps que pueden empatar) y prescribe fake timers en el diseño, aplicarlo de entrada en el test correspondiente. Mismo principio que `di-circular-import-extraction` de SPEC 0003, generalizado a cualquier mitigación ya prescrita en el diseño (no solo DI).
- Ninguno nuevo de dominio esta vez — RF3-RF6 son CRUD estándar sobre un patrón ya establecido en 0002 (`validate-before-persist-service`).

### Acción sobre CLAUDE.md / templates
- ✅ §4.1: matizada la nota de calibración de wall-clock con el 4º datapoint (ver diff en CLAUDE.md).
- ✅ §4.2: añadida nota al patrón de Tests sobre aplicar mitigaciones de flakiness prescritas por el diseño.
- ✅ §4.2 (Docs): añadida nota sobre convención de sección/nav para features-delta en `docs/index.html`.
- Sin cambios de alto impacto propuestos esta vez (no se tocan modelos, agentes ni reglas de negocio).
