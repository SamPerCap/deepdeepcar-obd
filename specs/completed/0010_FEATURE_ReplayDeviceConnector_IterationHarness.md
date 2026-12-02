# SPEC: Replay/Scripted DeviceConnector — Iteration Harness (sin hardware)

## Objetivo
Un `IDeviceConnector` alternativo que devuelve respuestas UDS **guionizadas** (deterministas), seleccionable por configuración, para poder ejercitar de punta a punta el pipeline HTTP → UDS → ODX **sin el dongle** y con datos realistas — el banco de pruebas para iterar los protocolos rápido y de forma robusta.

## Problema/Contexto
Hoy el conector por defecto (`BLEConnection`) es un stub que lanza → cualquier lectura da 503. Para afinar los protocolos "muchas veces" hace falta un camino determinista que NO dependa del hardware ni de Windows/BLE: así se valida que UDS (0003) + ODX (0004) + la ruta HTTP funcionan y se itera sobre el parsing/formato antes de pelear con el BLE real (0011).

## Reconciliación con el dominio actual (Paso 1)
- `IDeviceConnector` (core) ya existe: `connect(address)`, `disconnect()`, `isConnected()`, `send(data: Buffer): Promise<Buffer>`. DIP en su sitio.
- `di_container.ts` liga `TYPES.DeviceConnector → BLEConnection` (singleton). El propio comentario dice que cambiarlo es "one-line rebind". → añadir un conector nuevo = 1 binding + selección.
- El `UDSHandler` envía bytes crudos (`[0x10,0x03]`, `[0x22, didHi, didLo]`) y espera `[0x50,0x03]`, `[0x62, didHi, didLo, ...data]`, o `[0x7F, sid, nrc]`. El replay debe responder EXACTAMENTE en ese formato crudo (igual que los mocks de test `UDS_RESPONSES`).
- Los DIDs y sus rangos están en `odx_formulas.json` (IDE00193 bar, IDE00201 mA, IDE00202 boolean). El replay puede sembrar valores plausibles dentro de esos rangos.
- Ya existe el patrón de "respuestas UDS canónicas" en `tests/mocks/ble_responses.ts` — reutilizable como semilla.

## Requisitos Funcionales
- [x] RF1: `ReplayDeviceConnector implements IDeviceConnector`. `connect`/`disconnect`/`isConnected` triviales. `send(request)` inspecciona el request y devuelve la respuesta UDS cruda guionizada.
- [x] RF2: Comandos del `UDSHandler`: DiagnosticSessionControl (`10 03`→`50 03`, `10 01`→`50 01`) y ReadDataByIdentifier (`22 hi lo`→`62 hi lo <data>`), con NRC (`7F 22 31`) para DID no sembrado/negativo.
- [x] RF3: Datos por DID desde `replay_seed.ts` (mapa `didKey(hi,lo)→{data,negativeNrc?}`, no hardcode en el connector). Semilla: IDE00193→`[0x18]` (12 bar), IDE00201→`[0x96]` (150 mA).
- [x] RF4: Selección por env `DEVICE_CONNECTOR=replay|ble` (default `ble`), leída en `config.ts`, bind condicional en `di_container`.
- [ ] RF5: (Opcional, NO implementado) jitter entre lecturas — diferido; el valor es fijo. Trivial de añadir en `replay_seed`/connector.

## Criterios de Aceptación
- [x] CA1: Con `DEVICE_CONNECTOR=replay`, `GET /api/sensors/IDE00193/readings` → 200 `{did,value:12,unit:'bar',withinRange:true,range}` (no 503). Test de integración.
- [x] CA2: valor coherente con el rango (ODX sobre los bytes guionizados → 12 bar en [5,16]).
- [x] CA3: DID no sembrado/negativo → NRC → **502** end-to-end. Test de integración.
- [x] CA4: default `ble` → comportamiento actual (503) intacto; los 267 tests previos verdes (sin regresión).
- [x] CA5: openSession/read/closeSession y secuencia completa funcionan (el 200 del integration implica la secuencia).

## Restricciones Arquitectónicas
- Clean/SRP: el conector solo simula transporte; NO conoce ODX ni HTTP. El mapa de datos es config inyectada. DIP intacto (se liga a `IDeviceConnector`).
- Sin `any`, funciones ≤20 líneas, imports `@/`, JSDoc. Reutilizar `UDS_SERVICE`/`UDS_POSITIVE_RESPONSE` de 0003 para construir las respuestas (no números mágicos).
- No romper los 267 tests backend ni el binding por defecto.

## Archivos Afectados (previsto)
- `packages/backend/src/infrastructure/replay_device_connector.ts` (new)
- `packages/backend/src/infrastructure/replay_seed.ts` (new) — mapa DID→dataBytes (+ marca opcional de negativo)
- `packages/backend/src/config.ts` (modificar) — leer `DEVICE_CONNECTOR`
- `packages/backend/src/di_container.ts` (modificar) — bind condicional del conector
- `packages/backend/tests/unit/replay_device_connector.test.ts` (new)
- `packages/backend/tests/integration/sensors_replay.test.ts` (new) — GET readings con replay → 200

## Tests Requeridos
- Unit: `send([0x10,0x03])`→`[0x50,0x03]`; `send([0x22,0x00,0x93])`→`[0x62,0x00,0x93,<data>]`; DID negativo→`[0x7F,0x22,0x31]`; DID desconocido→decidir (NRC o error).
- Integration: con replay bindeado, GET /api/sensors/IDE00193/readings → 200 con valor en rango; DID negativo → 502; regresión: por defecto sigue 503.

## Esfuerzo Estimado
- [X] S — Wall-clock agentes: ~30-60 min nominal (~3-4x menos real).

## Retrospective — SPEC 0010

_(Implementada INLINE por el orquestador: el agente Arquitecto murió por límite de sesión de la cuenta (2ª vez esta jornada); la SPEC ya tenía contratos exactos y la feature es S, así que implementarla inline fue más eficiente que re-lanzar 3 agentes que seguían cayendo — coherente con la preocupación del usuario por el consumo.)_

### Qué salió bien
- **Recuperación ante corte de agente (lección 0004 aplicada)**: antes de relanzar, se verificó en disco que el Arquitecto no había escrito nada; se implementó inline en vez de reintentar a ciegas.
- La arquitectura limpia pagó: cambiar el transporte fue un **bind condicional de 1 rama** (`config.deviceConnector`), sin tocar `UDSHandler`/servicios/rutas (DIP). El harness da el pipeline HTTP→UDS→ODX determinista sin hardware → el usuario ya puede iterar protocolos.
- Cero fricción de contratos (los definí en la SPEC): `send` responde exactamente lo que `UDSHandler` espera (incluido el echo de DID bytes que valida `assertEcho`). 276/276 backend + typecheck limpio a la primera.

### Qué salió mal / notas
- **Límite de sesión recurrente**: los agentes (Arquitecto de 0009 y 0010) murieron a mitad. Patrón: para features S bien especificadas, implementar inline es más robusto que orquestar bajo presión de límite.
- `@unmanaged()` de nuevo necesario (Inversify 6) en el param con default del connector — ya documentado en QUICK_REFERENCE desde 0003.
- Docs: 0010 es tooling/harness (no flujo de usuario) → por convención NO recibe sección propia en index.html; consolidación ligera (specs + metadata + QUICK_REFERENCE), no las 9 tareas completas.

### Precisión de estimación
- Estimado: S / ~30-60 min agentes — Real: ~implementación inline en una pasada (sin agentes de Arch/Tests/Dev). El "coste" fue del orquestador, no de subagentes.

### Acción sobre CLAUDE.md / templates
- Reforzada (implícito): para SPECs S con contratos ya exactos, considerar implementación inline directa cuando el entorno esté golpeando límites de sesión — ahorra 3 spawns.
- Próximo: SPEC 0011 (BLE real Vgate/ELM327), spike-first con el dongle.
