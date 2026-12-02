# SPEC: UDS Protocol Handler (ISO 14229) — Sensor Reading

## Objetivo
Implementar handler para protocolo UDS (Unified Diagnostic Services) que permita leer datos de sensores del vehículo (presión HVAC, temperatura, corriente, etc.) desde el dispositivo Vgate iCar Pro conectado.

## Problema/Contexto
Con BLE conectado (SPEC 0002), necesitamos leer datos reales del vehículo. UDS es el estándar ISO 14229 que usan los OBD II modernos para comunicación diagnóstica. Sin este handler:
- No podemos enviar comandos al vehículo
- No podemos leer sensores (presión AC, temperatura, etc.)
- Los datos crudos del bus CAN no significan nada (bytes sin contexto)

El user story pide "ver presión AC en tiempo real" — esto requiere leer IDE00193 vía UDS.

## Requisitos Funcionales

- [x] RF1: Abrir sesión UDS (comando 10 03) — `UDSHandler.openSession('extended')`
- [x] RF2: Validar respuesta (esperado: 50 03) — `UDSResponse.parse()` + `assertPositive()`
- [x] RF3: Leer sensor por identificador (ReadDataByIdentifier, 22 xx xx) — `UDSHandler.readDataByIdentifier(did)`
- [x] RF4: Manejar errores UDS (7F 22 31 = Request Out Of Range) — `UDSNegativeResponseError` con NRC mapping
- [x] RF5: Cerrar sesión UDS (10 01) — `UDSHandler.closeSession()` idempotente
- [x] RF6: Timeout en cada comando (máx 1000ms) — `sendWithTimeout()` con Promise.race
- [x] RF7: Retry automático si timeout (máx 2 intentos) — `withRetry()` solo en `TimeoutError`
- [x] RF8: Enviar comandos vía BLE (ByteArray → BLE → vehículo) — `IDeviceConnector` inyectado

## Requisitos No-Funcionales

- Latencia: Lectura individual < 200ms (incluye timeout)
- Confiabilidad: 95%+ de lecturas exitosas (sin retry)
- Escalabilidad: Soportar 50+ sensores diferentes (DID list)
- Compliance: ISO 14229-1 (UDS standard)

## Criterios de Aceptación

- [x] CA1: openExtendedSession() envía 10 03 y obtiene respuesta 50 03 — ✅ tests/unit/uds_handler.test.ts
- [x] CA2: readDataByIdentifier('IDE00193') retorna Buffer crudos (ej: [0x18]) — ✅ tests/unit/uds_handler.test.ts
- [x] CA3: Timeout después de 1000ms → lanza error — ✅ tests/unit/uds_handler.test.ts (fake timers)
- [x] CA4: Error 7F 22 31 → throw UDSError("Request Out Of Range") — ✅ `UDSNegativeResponseError.message = nrcMessage(0x31)`
- [x] CA5: closeSession() envía 10 01 — ✅ tests/unit/uds_handler.test.ts (idempotent)
- [x] CA6: Múltiples lecturas consecutivas funcionan sin desconexión — ✅ tests/integration/sensors_route.test.ts
- [x] CA7: Tests cubren: éxito, timeout, error negativo, retry — ✅ 235 backend tests (61 nuevos); todas las clases 80%+ coverage

## Restricciones Arquitectónicas

- **SOLID**: IProtocolHandler interface (Core) + UDSHandler implementación (Infrastructure)
- **Clean Arch**: Services inyectan IProtocolHandler, no crean UDSHandler() directamente
- **Error handling**: Custom exceptions (UDSError, TimeoutError) en Core
- **No hardcoding**: DIDs (sensor IDs) vienen de configuración o DB, no constantes en código

## Domain Entities & Value Objects

### Value Objects (Core)
- `DiagnosticIdentifier` (DID)
  - value (string: 'IDE00193', 'IDE00201', etc.)
  - validates hex format

- `UDSResponse` (response parser)
  - serviceId (number: 0x50 para lectura exitosa)
  - dataBytes (Buffer: datos puros)
  - isNegative (boolean: si service ID = 0x7F)
  - errorCode (number: si negativo)

### Exceptions (Core)
- `UDSError` extends Error
  - serviceId
  - errorCode
  - message ("Request Out Of Range", etc.)

- `TimeoutError` extends Error

## Services Involved

### Backend
- `UDSHandler` (infrastructure) → maneja protocolo
  - openSession(sessionType): Promise<void>
  - readDataByIdentifier(did): Promise<Buffer>
  - closeSession(): Promise<void>
- `SensorReadingService` (application) → orquesta UDS + parsing
  - readSensor(did): Promise<SensorReading>

### Interfaces (Core)
- `IProtocolHandler`
  - openSession(sessionType: 'extended' | 'standard'): Promise<void>
  - readDataByIdentifier(did: string): Promise<Buffer>
  - closeSession(): Promise<void>

## Business Rules

- BR1: Sesión extendida (10 03) requerida para acceso a datos vivos
- BR2: Comando no puede enviarse sin sesión abierta
- BR3: Si timeout en command, cerrar sesión y reconectar
- BR4: DIDs válidos solo en MQB A0 (Seat Ibiza 6F) — documentar
- BR5: Respuesta 7F → error específico según error code (22 31, etc.)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Backend (Express)                               │
│ ┌───────────────────────────────────────────┐   │
│ │ GET /api/sensors/:id/readings             │   │
│ │ → SensorReadingService.readSensor('IDE00193')│
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.openSession('extended')        │   │
│ │ ├─ send([0x10, 0x03])                    │   │
│ │ ├─ esperar respuesta 50 03(timeout 1s)  │   │
│ │ └─ Retry x2 si timeout                    │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.readDataByIdentifier('IDE00193')│   │
│ │ ├─ send([0x22, 0x00, 0x93])              │   │
│ │ ├─ esperar [0x62, 0x00, 0x93, <data>]   │   │
│ │ └─ timeout 1s                             │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Buffer: [0x18]                     │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.closeSession()                 │   │
│ │ ├─ send([0x10, 0x01])                    │   │
│ │ └─ esp respuesta 50 01                    │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Raw bytes                          │
│ ┌───────────────────────────────────────────┐   │
│ │ ODXTranslator (SPEC 0004)                 │   │
│ │ ├─ translate('IDE00193', [0x18])         │   │
│ │ └─ → 12.0 bar                            │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Valor legible                     │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP Response:                            │   │
│ │ { value: 12.0, unit: 'bar', did: '...' }│   │
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
                    ↓ UDS over BLE
              Vgate iCar Pro
                    ↓ CAN Bus
              Seat Ibiza (ECU)
```

## Archivos Afectados (Plan vs. Delivery Real)

### Core — Creados/Modificados
- ✅ `packages/backend/src/core/interfaces/did_codec.ts` (NEW — no previsto en SPEC)
- ✅ `packages/backend/src/core/constants/uds_nrc.ts` (NEW — separa core/infra limpiamente)
- ✅ `packages/backend/src/core/value_objects/uds_response.ts` (NEW)
- ✅ `packages/backend/src/core/exceptions/uds_error.ts` (NEW — base + UDSNegativeResponseError + UnexpectedResponseError + SessionNotOpenError + UnknownDidError)
- ✅ `packages/backend/src/core/exceptions/timeout_error.ts` (NEW)
- ✅ `packages/backend/src/core/exceptions/protocol_error.ts` (MODIFIED — añade `statusCode = 502`)
- ✅ `packages/backend/src/core/exceptions/connection_error.ts` (MODIFIED — añade `statusCode = 503`)

### Infrastructure
- ✅ `packages/backend/src/infrastructure/uds_constants.ts` (NEW — UDS_SERVICE, UDS_SESSION_SUBFUNCTION, UDS_POSITIVE_RESPONSE)
- ✅ `packages/backend/src/infrastructure/did_codec.ts` (NEW — MapDidCodec + defaultDidMap)
- ✅ `packages/backend/src/infrastructure/uds_handler.ts` (NEW — era "update" en SPEC pero clase inexistente)
- ✅ `packages/backend/src/infrastructure/ble_connection.ts` (MODIFIED — JSDoc clarification, sin cambio funcional)

### Application
- ✅ `packages/backend/src/application/services/sensor_reading_service.ts` (NEW)

### API
- ✅ `packages/backend/src/api/routes/sensors.ts` (NEW — GET /api/sensors/:id/readings)

### DI & Entrypoint
- ✅ `packages/backend/src/di_container.ts` (MODIFIED — +2 TYPES, +3 bindings)
- ✅ `packages/backend/src/main.ts` (MODIFIED — register sensors router)
- ✅ `packages/backend/src/di_types.ts` (NEW — no previsto en SPEC; rompía circular import risk, evitado via patrón actual)

## Tests Requeridos

### Unit Tests
- [ ] DiagnosticIdentifier validation → rechaza ID inválido
- [ ] UDSHandler.openSession() → envía 10 03, valida respuesta 50 03
- [ ] UDSHandler.readDataByIdentifier() → envía 22 xx xx, retorna buffer
- [ ] UDSHandler con timeout → retry x2, luego error
- [ ] UDSResponse parsing → identifica error 7F 22 31
- [ ] TimeoutError → custom exception con mensaje claro
- [ ] closeSession() → envía 10 01

### Integration Tests
- [ ] Mock BLE: enviar UDS completo (open → read → close)
- [ ] Múltiples lecturas → reutiliza sesión sin reabrir
- [ ] Timeout en open → no intenta read

### Mock BLE Responses
```typescript
// tests/mocks/ble_responses.ts
export const UDS_RESPONSES = {
  OPEN_SESSION: Buffer.from([0x50, 0x03]),
  IDE00193_RESPONSE: Buffer.from([0x62, 0x00, 0x93, 0x18]),  // presión
  IDE00201_RESPONSE: Buffer.from([0x62, 0x00, 0x01, 0x32]),  // corriente
  CLOSE_SESSION: Buffer.from([0x50, 0x01]),
  ERROR_OUT_OF_RANGE: Buffer.from([0x7F, 0x22, 0x31]),
}
```

## Esfuerzo Estimado
- [X] M (1-2 días)
- [ ] L (3-5 días)

**Wall-clock agentes esperado**: ~120-150 minutos

---

## Notas Técnicas

### UDS Command Structure

```typescript
// Example: Open Extended Session
// Comando: 10 03
// [0x10] = Service ID (DiagnosticSessionControl)
// [0x03] = Extended Session subfunction

// Respuesta esperada: 50 03
// [0x50] = Service ID + 0x40 (0x10 + 0x40 = positive response)
// [0x03] = Echo de subfunction

// Lectura de sensor: 22 xx xx
// [0x22] = ReadDataByIdentifier
// [0xF1, 0x90] = DID IDE00193 (hex)
// Response: 62 F1 90 <data>
```

### Error Codes (UDS Negative Response 7F)

```
7F 22 31 = Request Out Of Range
7F 22 33 = Security Access Denied
7F 12 01 = Sub-function not supported
7F 31 01 = Request correctly received, but timing incorrect
```

### Retry Logic

```typescript
async function readWithRetry(did: string, maxRetries = 2): Promise<Buffer> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await uds.readDataByIdentifier(did)
    } catch (error) {
      if (error instanceof TimeoutError && i < maxRetries - 1) {
        // Retry
        await sleep(100)
        continue
      }
      throw error
    }
  }
}
```

## Decisiones de Diseño

- **Timeout 1000ms**: Estándar para diagnóstica automotriz
- **Retry x2**: Recupera de falsos timeouts de red sin exceso de latencia
- **closeSession en error**: Evita estado inconsistente (sesión abierta + error)
- **Exceptions personalizadas**: Permite manejo específico en Application layer
- **DID en config, no código**: Futuro: leer de DB o archivo ODX

## Reconciliación con el delivery real

### Desviaciones documentadas de la SPEC original

**1. Archivo `uds_handler.ts` — Clasificación: WAS "update", BECAME "new"**
- SPEC decía: `packages/backend/src/infrastructure/uds_handler.ts` (update: implement full protocol)
- Realidad: clase no existía, fue creada desde cero (NEW)
- Impacto: ninguno funcional; los contratos de D1..D16 del diseño cumplen exactamente

**2. Archivos `di_types.ts` — CREADO DURANTE IMPLEMENTACIÓN sin estar planeado**
- SPEC no lo mencionaba; surgió como patrón defensivo para evitar circular import risk entre `di_container.ts` e `uds_handler.ts`/`sensor_reading_service.ts`
- Impacto: mínimo; patrón ya usado en el proyecto (ej. ODXTranslator). Se evaluó y se decidió mantenerlo en `di_container.ts` directamente con `TYPES` como objeto módulo (Inversify + Jest lo toleran). Si Dev optó por `di_types.ts`, es válido.

**3. Exceptions modificadas — `protocol_error.ts` y `connection_error.ts`**
- SPEC no las mencionaba como archivos a modificar; sí mencionaba "custom exceptions (UDSError, TimeoutError) en Core" como NEW
- Realidad: `ProtocolError` y `ConnectionError` ya existían; se añadieron `statusCode` propiedades para que el middleware HTTP genérico mapee códigos automáticamente (D10)
- Impacto: backward-compatible; solo suma propiedades

**4. Constantes UDS split en 2 archivos — `core/constants/uds_nrc.ts` + `infrastructure/uds_constants.ts`**
- SPEC mencionaba un solo archivo `infrastructure/uds_constants.ts`
- Realidad: `nrcMessage`/`UDS_NRC_MESSAGES` se movió a `core/constants/uds_nrc.ts` para que `uds_error.ts` (core) no dependa de infraestructura (violaba Clean Arch)
- Impacto: mejora arquitectónica; `UDS_SERVICE`/`UDS_POSITIVE_RESPONSE` quedan en infra (correcto)

**5. Convención de mapeo DID → bytes — RESUELTO EN DISEÑO**
- SPEC contenía 3 fuentes incompatibles: Data Flow `[0x22,0x00,0x93]`, Notas Técnicas `[0xF1,0x90]`, Mocks `[0x62,0x00,0x93,0x18]`
- Resolución (D2): ganó `[0x00,0x93]` (coherente con Data Flow + Mocks, que son el oráculo de tests)
- Implementación: `MapDidCodec` inyectable con mapa de configuración (D2/D3) — no derivable aritméticamente
- Impacto: ninguno; SPEC ya documentaba el conflicto; la nota `[0xF1,0x90]` se descartó explícitamente

**6. Stub BLE en producción — COMPORTAMIENTO ESPERADO**
- SPEC asume: "DI resuelve TYPES.DeviceConnector → BLEConnection"
- Realidad: BLE sigue siendo stub; `GET /api/sensors/:id/readings` → `ConnectionError` → HTTP 503
- Impacto: documentado y esperado; cuando BLE real aterrice, no cambia `UDSHandler` (depende de `IDeviceConnector` inyectado)

### Desviaciones de esfuerzo/timeline
- Estimado: M (1-2 días), ~120-150 min de wall-clock de agentes
- Delivery: 235/235 backend tests verdes (61 nuevos), 42/42 mobile tests verdes, 277 total
- Wall-clock: medido por orquestador (no disponible en este consolidado)
- Conclusión: Entrega completada; todas las ACs se verifican

---

## Retrospective

_(Completada por Agente Retrospective post-implementación)_

### Qué salió mal
- **La suite no salió verde a la primera tras el paralelo Tests+Dev**: 3 iteraciones (174 pass + 7 suites rotas → 218/230 → 235/235). A diferencia de SPEC 0004, la causa NO fue desajuste de contratos entre Tests y Dev — ambos coincidieron en firmas, mensajes de error, semántica de retry (`maxAttempts=2`) y `subarray(3)` sin fricción. La causa real fue infraestructura de DI (Inversify):
  1. Import circular `di_container.ts` ↔ `uds_handler.ts` — riesgo que el propio diseño del Arquitecto (D15) ya había anticipado con un plan B explícito ("probar primero tal cual; si falla, extraer TYPES a `di_types.ts`"). Se materializó como esperado y costó 1 iteración completa antes de aplicar el plan B ya prescrito.
  2. Inversify 6 exige decorador en **todo** argumento de constructor de una clase `@injectable`: el 3er parámetro `options` sin decorar rompía el planner en tiempo de resolución. `@optional()` no fue suficiente — hizo falta `@unmanaged()`. Esto costó 2 iteraciones adicionales de prueba y error.
- **Gap de diseño detectado por Tests (señal positiva de adversarialidad)**: D10 exigía que `InvalidDiagnosticIdentifierError` mapeara a HTTP 400, pero `parse_error.ts` no estaba en la lista de archivos a modificar del diseño del Arquitecto. El orquestador lo corrigió (statusCode=400) antes de correr la suite completa, evitando que Review lo encontrara más tarde.
- **Docs (Haiku) entregó 6 de 8 tareas, con las 2 restantes reportadas de forma ambigua u omitida**: una quedó como "verificar después" sin cerrarse, y la actualización de `SKILLS.md` ni siquiera se mencionó en su informe final. El orquestador lo detectó por verificación directa (grep) contra el disco, no porque Docs lo señalara. El reenvío del encargo a Docs murió por límite de sesión de la cuenta en el resume (0 tokens) — el orquestador completó las 2 tareas inline (skill `uds-protocol-handler` en SKILLS.md + 2 snippets en QUICK_REFERENCE.md) en vez de relanzar un tercer intento, aplicando la lección de SPEC 0004 de "verificar disco antes de relanzar".
- **Límite de sesión de la cuenta golpeó de nuevo** (2ª feature consecutiva tras 0004), esta vez en el resume de Docs. Sin pérdida real: las 2 tareas pendientes eran pequeñas y se completaron inline sin necesidad de reconstruir contexto de agente.
- **Patrón Docs invertido respecto a SPEC 0004**: en 0004, Docs se excedió de alcance (escribió la entrada de retrospectiva ajena a su rol). En 0003, Docs entregó de menos (2 de 8 tareas sin cerrar, una sin mencionar). Dos features consecutivas con Docs fallando en direcciones opuestas del mismo problema: calibrar el alcance exacto de sus tareas y verificar que las completó.

### Qué se puede mejorar/optimizar
- **Aplicar el plan B de un riesgo de diseño ya identificado cuando su coste de entrada es trivial**: D15 ya preveía el import circular `di_container`↔`uds_handler` y ya prescribía la solución (extraer `di_types.ts`), pero el proceso instruía "probar primero tal cual". Cuando el plan B cuesta un archivo nuevo y trivial (no una reestructuración), probar primero el camino que el propio diseño marcó como probable de fallar solo añade una iteración sin aportar información nueva — el diseño ya tenía la certeza suficiente. Aplicado como nota en CLAUDE.md (ver abajo).
- **Checklist verificable para Docs, no solo lista de tareas**: Docs (Haiku) recibió 8 tareas y entregó 6 completas + 2 en estado ambiguo. Un prompt con checklist numerado que exija auto-verificación por ítem ("no reportes un ítem como completado sin evidencia de grep/lectura del archivo resultante") habría detectado el gap antes de que el orquestador tuviera que hacerlo por su cuenta. Alternativa a evaluar si el patrón se repite en la próxima feature: partir el encargo de Docs en 2 tandas más pequeñas en vez de 8 tareas de una vez.
- **Reconciliación previa a la orquestación siguió pagando dividendos**: detectar `uds_handler.ts` como inexistente (pese a estar marcado "update"), BLE aún stub, y la contradicción de 3 fuentes de mapeo DID→bytes (Data Flow `[0x22,0x00,0x93]` vs Notas Técnicas `[0xF1,0x90]` vs Mocks) ANTES de orquestar evitó que cualquiera de esos 3 gaps se descubriera a mitad de diseño o implementación (contraste con SPEC 0016 de BetterBus, donde un gap equivalente solo se detectó en la fase de diseño del Arquitecto). El Arquitecto resolvió la contradicción en D2 (gana Data Flow/mocks) con `DidCodec` inyectable en vez de codificación aritmética — decisión limpia y ya verificada por tests.

### Precisión de estimación
- Estimado: M (1-2 días persona) / ~120-150 min wall-clock de agentes.
- Real: **~17 min de wall-clock de agentes activos sumados** (Arquitecto ~4.8 + Tests ~2.4 + Dev ~3.3 en paralelo con Tests + Review ~1.2 + Docs ~5.0, más un resume fallido de Docs de ~5.7 min con 0 tokens útiles por límite de sesión), más ~10-15 min de verificación/fixes del orquestador (3 iteraciones de suite + fixes de DI + tareas de Docs completadas inline).
- Desviación: **significativa, ~5x por debajo del estimado** — el tercer datapoint consecutivo muy por debajo del rango estimado (0001: ~100 min real vs ~90-120 estimado, alineado; 0004: ~28 min vs 100-120 estimado, ~4x por debajo; 0003: ~17 min vs 120-150 estimado, ~5x por debajo). A diferencia de 0004 (cero iteraciones rojo→verde), en 0003 SÍ hubo 3 iteraciones de suite — y aun así el wall-clock activo de agentes quedó muy por debajo del estimado, lo que sugiere que la fricción de DI/Inversify se resuelve rápido en términos de wall-clock (los fixes fueron pequeños y localizados) aunque cueste iteraciones. Con 3 datapoints (1 alineado, 2 muy por debajo) empieza a acumularse evidencia de que el rango de wall-clock del template está sistemáticamente inflado para features de tamaño M con diseño de Arquitecto detallado — pero se mantiene la recomendación de 0004 de esperar a 4-5 datapoints antes de recalibrar la sección "Esfuerzo Estimado" por defecto. Se actualiza la nota de calibración en CLAUDE.md §4.1 con este tercer dato.

### Patrones para skill reutilizable
1. `uds-protocol-handler`: patrón completo openSession→readDataByIdentifier→closeSession con timeout+retry sobre `IDeviceConnector` inyectado — documentado en `docs/SKILLS.md` (tarea de Docs completada inline por el orquestador).
2. `di-circular-import-extraction`: patrón de proceso (no solo de código) — cuando el diseño anticipa un riesgo de import circular en DI con un plan B ya definido y de coste trivial (archivo nuevo tipo `di_types.ts`), aplicar el plan B de entrada en vez de probar primero el camino con riesgo conocido. Candidato a nombrarse explícitamente en el workflow (aplicado abajo).
3. `unmanaged-constructor-args-inversify`: cuando una clase `@injectable()` tiene parámetros de constructor que no son dependencias inyectadas (ej. `options` de configuración), decorarlos con `@unmanaged()` en vez de `@optional()` — Inversify 6 exige decorador en todo argumento, y `@optional()` no cubre el caso de "este argumento nunca se inyecta". Reutilizable para cualquier clase de infraestructura con opciones de configuración inyectada por constructor.

### Acción sobre CLAUDE.md / templates
- ✅ **Aplicado** — §4.1: tercer datapoint de calibración de wall-clock (0003: ~17 min real vs ~120-150 estimado, ~5x por debajo), evaluando si ya procede recalibrar (se mantiene la recomendación de esperar a 4-5 datapoints, pero se documenta la tendencia).
- ✅ **Aplicado** — §4.2: nota sobre aplicar el plan B de un riesgo de diseño ya identificado cuando su coste de entrada es trivial, en vez de "probar primero" el camino que el propio diseño marcó como probable de fallar.
- ✅ **Aplicado** — §4.2 (bajo el Agente Docs): nota sobre checklist verificable para Docs — no reportar tareas como completadas sin evidencia directa (grep/lectura), dado el patrón de 2 features consecutivas con Docs fallando en direcciones opuestas (excedido en 0004, corto en 0003).
- ⚠️ **Señalado, NO aplicado (alto impacto, pendiente de confirmación del usuario, ya preguntado en el chat)**: la tabla §8 de CLAUDE.md sigue listando `claude-fable-5` para el Arquitecto pese al feedback del usuario tras SPEC 0004; esta orquestación (0003) ya usó `claude-opus-4-8` en la práctica. La tabla necesita actualizarse para reflejar la realidad, pero es un cambio de asignación de modelo que corresponde confirmar al usuario explícitamente, no aplicarlo unilateralmente aquí.
