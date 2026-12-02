# SPEC: Vgate iCar Pro BLE Transport (ELM327 sobre BLE, backend Node)

## Objetivo
Implementar el transporte BLE real en el backend (Node, en el portátil) que conecta con el dongle Vgate iCar Pro y permite que el `UDSHandler` (0003) lea datos reales del vehículo, reemplazando el stub `BLEConnection`.

## Problema/Contexto
Es el gran gap para leer el coche de verdad. Decisión de arquitectura (2026-07-06, confirmada con el usuario): **BLE + UDS viven en el backend del portátil**; el móvil es un consumidor opcional del API. El dongle se empareja por BLE con el portátil; el backend habla con él.

## ⚠️ Incógnitas a validar MUY temprano (spike antes de dar la SPEC por buena)
Esta feature tiene incertidumbre alta; trátala como spike iterativo con el dongle:
1. **Librería BLE en Node/Windows**: candidata `@abandonware/noble` (BLE GATT central). Windows es su plataforma más floja (bindings WinRT). Validar PRIMERO que Node en este Windows puede escanear y conectar al Vgate; si no, evaluar alternativas (BLE USB dongle dedicado, otra lib, o correr el backend en Linux/RPi). NO escribir el resto hasta confirmar conexión básica.
   - **Resuelto (2026-07-10)**: `@abandonware/noble` falla al instalar en este portátil — su binding nativo (`bluetooth-hci-socket`) requiere compilar con `node-gyp`, y no hay Visual Studio Build Tools ("Desktop development with C++") instalados. **Sustituida por `@stoprocent/noble`** (fork activo, binarios N-API precompilados, soporte WinRT explícito) — instala sin compilar nada. Smoke test confirmado en este portátil: `noble.state` reporta `poweredOn` y `startScanningAsync()` detecta dispositivos BLE reales del entorno (auriculares, etc.). El Vgate concreto en sí **no** se ha probado todavía (dongle no conectado/alimentado durante esta sesión) — pendiente de una sesión con el dongle enchufado al coche. Ver script `packages/backend/scripts/probe_vgate.ts` (`npm run probe:ble`) para esa validación.
2. **Perfil GATT del Vgate**: descubrir por escaneo el service + characteristics reales (típico ELM327-BLE: service 0xFFF0/0xFFE0, write char + notify char; confirmar UUIDs con el dispositivo).
3. **Protocolo: el Vgate habla ELM327, NO UDS crudo.** El `UDSHandler` emite bytes UDS crudos (`10 03`, `22 xx xx`); el ELM327 espera comandos de texto (`ATZ`, `ATE0`, `ATSP6`/`ATSP0`, `ATSH <header>`, luego el payload en hex ASCII) y responde ASCII-hex terminado en `>`. → hace falta una **capa de traducción ELM327** entre el UDSHandler y el pipe BLE.

## Reconciliación con el dominio actual (Paso 1)
- `IDeviceConnector.send(Buffer): Promise<Buffer>` asume un "tubo de bytes crudos" — pero el Vgate no lo es. Decisión de diseño (a resolver por el Arquitecto): **NO meter la lógica ELM327 dentro del connector BLE crudo**. Mejor separar en dos piezas tras `IDeviceConnector`:
  - `BleBytePipe`: transporte BLE puro (write/notify de bytes) sobre noble.
  - `Elm327DeviceConnector implements IDeviceConnector`: traduce bytes UDS crudos ↔ comandos/respuestas ELM327, usando el `BleBytePipe`. Es lo que se liga a `TYPES.DeviceConnector`.
  Así el `UDSHandler` no cambia (sigue viendo `IDeviceConnector` con bytes crudos) y la complejidad ELM327 queda encapsulada (SRP/DIP). CONFIRMAR este diseño en la fase de Arquitecto.
- Se apoya en el harness de SPEC 0010: desarrollar/validar el mapeo ELM327↔UDS contra respuestas conocidas antes de fiarlo todo al hardware.

## Requisitos Funcionales (borrador — refinar tras el spike)
- [x] RF1: `BleBytePipe` (noble): escanear por dirección MAC, conectar, suscribir notify, `writeAsync`, exponer un `send(bytes): Promise<bytes>` a nivel de wire (acumula notifies hasta terminador). Implementado en `NobleBleBytePipe` sobre `@stoprocent/noble` (2026-07-10). Escaneo/conexión a un dispositivo BLE real ya validado (auriculares, etc.); **conexión al Vgate concreto pendiente de sesión con el dongle físico**.
- [x] RF2: `Elm327DeviceConnector`: init ELM327 (ATZ/ATE0/ATL0/ATSP...), set header (ATSH) para UDS, enviar payload hex, parsear respuesta ASCII-hex → Buffer crudo que el UDSHandler entiende.
- [x] RF3: `connect(address)`/`disconnect()`/`isConnected()` reales; timeouts y reintentos coherentes con los del UDSHandler.
- [x] RF4: Selección por `DEVICE_CONNECTOR=ble` (reusa el mecanismo de 0010) → liga `Elm327DeviceConnector` + `NobleBleBytePipe` en `di_container.ts` (2026-07-10); reemplaza el stub `BLEConnection` (eliminado).
- [x] RF5: Robustez: fallo de conexión/timeout no crashea el proceso; logs claros para depurar el protocolo (el usuario iterará mucho).

## Criterios de Aceptación (validación con hardware, manual)
- [ ] CA1: (manual, con dongle) el backend conecta al Vgate y lee IDE00193 → valor plausible. **Pendiente — requiere el dongle físico enchufado al coche.** Herramienta lista: `npm run probe:ble -- <MAC>` (dentro de `packages/backend`).
- [ ] CA2: (manual) lecturas consecutivas estables; reconexión tras desconexión. **Pendiente — misma sesión con hardware que CA1.**

> **Nota sesión hardware 2026-07-30**: el usuario validó el transporte **en la app Android (APK release)**, cuyo camino es `react-native-ble-plx` (SPEC 0024, cerrada ese día). Esta SPEC 0011 es el transporte del **backend** (`noble` + `npm run probe:ble`), un camino distinto que **no** se ejercitó. Dado el pivote a Android-only, el backend está congelado; estas CA1/CA2 podrían no validarse nunca por esa vía. Disposición pendiente del usuario: cerrar como "superada por 0024 (mobile)" o dejar abierta. No se cierra sin decisión explícita.
- [x] CA3: init ELM327 + traducción cubiertos por tests unit con un `BleBytePipe` mockeado (respuestas ASCII-hex de ejemplo → Buffer esperado).
- [x] CA4: por defecto (`DEVICE_CONNECTOR` != ble o sin hardware) no rompe nada; el harness de replay (0010) sigue disponible.
- [x] CA5 (nuevo, 2026-07-10): `NobleBleBytePipe` cubierto por tests unit con `@stoprocent/noble` mockeado (scan por dirección, timeout de escaneo, descubrimiento de servicio/characteristics, acumulación de notify hasta el terminador, timeout de escritura, cierre idempotente) — ver `tests/unit/noble_ble_byte_pipe.test.ts`.

## Nota de sesión (2026-07-10) — hallazgos fuera del alcance original de esta SPEC
Al intentar validar CA1/CA2 end-to-end vía HTTP, se confirmó un gap arquitectónico **preexistente y ajeno a esta SPEC**: ninguna ruta HTTP actual (`POST /api/devices`, `GET /api/sensors/:id/readings`) llama a `IDeviceConnector.connect(address)` — `DeviceService` (SPEC 0005) es bookkeeping puro, deliberadamente desacoplado del transporte físico (ver docstring de `Device` entity). Por tanto `GET /api/sensors/...` seguirá devolviendo 503 aunque el transporte BLE real funcione, hasta que una SPEC futura decida cómo/cuándo disparar `connect()` (p. ej. al añadir un dispositivo, o un endpoint explícito de "activar transporte"). No se ha tocado `DeviceService` para no romper su contrato ya testeado (SPEC 0005) con una decisión de diseño no discutida. Mientras tanto, `scripts/probe_vgate.ts` valida el transporte real fuera de la API HTTP.

**Actualización (cerrado más tarde en la misma SPEC, commit `a293c4e` "Implement real Vgate BLE transport"):** el gap de arriba **ya está cerrado**. Se añadió `POST /api/devices/:id/connect-transport` (`devices.ts`), que resuelve el `IDeviceConnector` singleton del contenedor DI en tiempo de request y llama a `connector.connect(device.address.value)` de verdad (`DeviceService.connectTransport`, con tests en `device_service_connect_transport.test.ts` y `devices_connect_transport_endpoint.test.ts`). La UI de `#devices` ya tiene un botón por fila ("Conectar transporte real", `devices.js`) ligado a `api.connectDeviceTransport(id)`. Como `ObdPidScanner`/`UdsDidScanner`/`UDSHandler` (usados por `GET /api/sensors/:id/readings` y `POST /api/discovery/start`, SPEC 0021) resuelven el **mismo singleton** de conector, una vez conectado por esa ruta, tanto las lecturas de sensores como el descubrimiento funcionan de verdad contra hardware real — sin necesitar `probe_vgate.ts` para nada más que el chequeo aislado de CA1/CA2. Dejo esta nota en vez de reescribir el párrafo de arriba porque documenta la evolución real del hallazgo, no solo el estado final.

## Restricciones Arquitectónicas
- Encapsular ELM327 y BLE en infraestructura; `UDSHandler`/servicios/HTTP intactos. DIP: se liga a `IDeviceConnector`. Sin `any` salvo frontera con noble (documentado). Logs de wire para depuración.

## Archivos Afectados
- `packages/backend/src/infrastructure/ble/elm327_device_connector.ts` ✅
- `packages/backend/src/infrastructure/ble/elm327_codec.ts` ✅ — traducción UDS bytes ↔ ELM327 texto/hex
- `packages/backend/src/infrastructure/ble/noble_ble_byte_pipe.ts` ✅ (2026-07-10) — impl. concreta de `BleBytePipe` sobre `@stoprocent/noble`
- `packages/backend/src/config.ts` + `di_container.ts` (bind ble) ✅ (2026-07-10) — reemplaza el stub `BLEConnection` (eliminado, junto a su test)
- `packages/backend/package.json` (+`@stoprocent/noble`, no `@abandonware/noble` — ver Incógnita 1)
- `packages/backend/scripts/probe_vgate.ts` ✅ (2026-07-10) — validación manual fuera de la API HTTP (ver "Nota de sesión")
- tests unit del codec ELM327 + connector con pipe mockeado ✅; tests unit de `NobleBleBytePipe` con noble mockeado ✅

## Dependencias / orden
- **Hacer DESPUÉS de 0010** (harness de iteración) — permite desarrollar el codec ELM327 contra datos deterministas.
- Empezar por un **spike de conexión** (incógnita 1) antes de comprometer el resto.

## Esfuerzo Estimado
- [ ] M / posible L — alta incertidumbre (hardware + Windows BLE + ELM327). Wall-clock no estimable con fiabilidad hasta el spike.

## Reconciliación de alcance (orquestación 2026-07-06)
Decisión del usuario al invocar `/orchestrate-feature`: esta SPEC mezcla un **spike de hardware** (noble en Windows, perfil GATT, conexión real al dongle; CA1/CA2 manuales) con un **núcleo determinista testeable**. Se orquesta **SOLO el núcleo determinista**, respetando la regla del propio spec ("NO escribir el resto hasta confirmar conexión básica"):

**En alcance de esta orquestación (headless, Jest, sin hardware):**
- `BleBytePipe` — **interfaz** de transporte BLE puro (write/notify de bytes, `send(bytes): Promise<bytes>` a nivel wire acumulando hasta terminador `>`). Solo la abstracción; la impl. noble concreta queda diferida.
- `elm327_codec` — traducción pura UDS bytes crudos ↔ comandos/respuestas ELM327 (ASCII-hex). Cubre RF2 (parte lógica) y CA3.
- `Elm327DeviceConnector implements IDeviceConnector` — orquesta init ELM327 + set header + encode/decode usando un `BleBytePipe` (mockeado en tests). Cubre RF2, RF3 (lógica), RF5 (robustez de parseo/errores).

**Diferido a sesión con hardware (NO en esta orquestación):**
- ~~`ble_byte_pipe` concreto con noble + validación de la Incógnita 1~~ — **hecho 2026-07-10** (`NobleBleBytePipe` sobre `@stoprocent/noble`; ver Incógnita 1 arriba). RF1 completo.
- ~~Binding `DEVICE_CONNECTOR=ble` → `Elm327DeviceConnector`~~ — **hecho 2026-07-10**. RF4 completo.
- CA1, CA2 (validación manual con dongle) — **siguen pendientes**: requieren el Vgate físico enchufado al coche, no disponible durante la sesión del 2026-07-10.

## Retrospective

**Alcance de esta retrospectiva**: cubre SOLO la orquestación del **núcleo determinista** (codec ELM327 + `Elm327DeviceConnector` + interfaz `BleBytePipe`, ver "Reconciliación de alcance" arriba). La retrospectiva del spike de hardware (`ble_byte_pipe` concreto con noble, RF1/RF4, CA1/CA2) se escribirá cuando esa sesión con el dongle real ocurra — esta entrada NO la anticipa ni la sustituye.

### Qué salió mal
- **Colisión de número de SPEC entre proyectos**: al invocar `/orchestrate-feature`, el argumento llegó primero como "Spec 0011 Coche" en la sesión de **BetterBus**, donde 0011 ya es una SPEC distinta y completada (Mermaid). El orquestador detectó la incoherencia (título no coincidía con el dominio) y preguntó al usuario antes de proceder, pero costó una ronda de ida y vuelta. Causa raíz: `/orchestrate-feature` no fuerza una verificación temprana de que el número + proyecto realmente corresponden al título de la SPEC en disco antes de leerla a fondo.
- **Fricción menor de Review** (no bloqueante, resuelta inline por el orquestador, sin ronda extra de Dev): 3 nits — (1) rama muerta/inalcanzable en el mapeador de tokens del codec, (2) rama del parámetro por defecto del constructor del connector sin cobertura (~66% branch), (3) decodificación multi-frame fuera de alcance sin documentar explícitamente. Los 3 se corrigieron directamente sin re-invocar a Dev.
- Sin fricción de contratos entre Tests y Dev (ver "Qué salió bien") — no hay nada más que reportar en esta categoría.

### Qué se puede mejorar/optimizar
- **Proceso — sanity check de número de SPEC cross-proyecto**: `/orchestrate-feature <Proyecto> <NNNN>` debería, como primer paso (antes incluso del Sync-Check del Paso 0), confirmar que `specs/{backlog,active}/<NNNN>_*` existe dentro del `<Proyecto>` indicado y que su título es coherente con lo que el usuario está pidiendo, en vez de asumir que el número por sí solo es suficiente contexto. Este proyecto (Coche) y BetterBus numeran SPECs de forma independiente, así que colisiones de número entre proyectos son estructuralmente posibles y volverán a pasar. Aplicado abajo en CLAUDE.md.
- **Precedente reutilizable — "spike/hardware SPEC → orquestar solo el núcleo determinista"**: SPEC 0011 replica para un caso *hardware* el patrón ya usado para SPECs config-only/documentales en otros proyectos (fusionar agentes cuando el tipo de SPEC no encaja con los 5 completos). Aquí el ajuste fue distinto: no se fusionaron agentes, se **redujo el alcance** de RF/CA a la porción testeable sin hardware, dejando el resto explícitamente diferido y la SPEC en `active/` (no `completed/`) hasta que el spike real ocurra. Vale la pena registrar esto como precedente explícito para que la próxima SPEC con dependencia de hardware no reinvente la decisión desde cero. Aplicado abajo en CLAUDE.md.
- Nada que reprochar al patrón de contratos-primero — ya está consolidado (ver abajo); no hace falta más ajuste ahí.

### Precisión de estimación
- Estimado: **M / posible L — "wall-clock no estimable con fiabilidad hasta el spike"** (la incertidumbre venía del hardware, no del núcleo lógico).
- Real (núcleo determinista, único alcance orquestado): Architect ~180s (~3 min), Dev ~106s (~1.8 min), Tests ~91s (~1.5 min, en paralelo con Dev), Review sustancial (nits inline, sin ronda extra), Docs ~236s (~4 min).
- **Desviación**: significativa, en la dirección ya conocida del proyecto (~4-5x por debajo de un M típico) — pero el dato interesante no es la magnitud sino la **calibración del método de estimar**: la propia SPEC ya advertía que era imposible estimar wall-clock ANTES del spike, precisamente porque mezclaba incertidumbre de hardware con lógica determinista en la misma cifra. En cuanto el alcance se separó (Paso "Reconciliación de alcance") y se orquestó solo la parte determinista, esa parte estimó y se comportó como una SPEC M normal — consistente con el patrón de calibración de 8 datapoints previos en `docs/RETROSPECTIVE.md`. **Lección**: cuando una SPEC mezcla incertidumbre externa (hardware, red, servicios de terceros) con lógica interna determinista, "no estimable" aplica al conjunto pero NO a la porción determinista una vez descopada — sepáralas en la sección "Esfuerzo Estimado" en vez de heredar la etiqueta de "no estimable" para todo.

### Patrones para skill reutilizable
1. **`contracts-first-parallel-orchestration`** (reconfirmado, no nuevo): Architect (Opus) produce un documento de contrato exacto (firmas, valores byte/string exactos, condiciones de throw) compartido; Tests (Sonnet) y Dev (Opus) lo consumen en paralelo sobre archivos disjuntos. Resultado en 0011: Dev typecheck limpio y Tests 35/35 verde a la primera, cero iteraciones rojo→verde, cero desajustes de contrato. Es ya el 2º+ datapoint consecutivo de este patrón en el proyecto (ver SPEC 0003/0004 en `docs/RETROSPECTIVE.md`) — suficientemente probado como para tratarlo como práctica por defecto, no como experimento.
2. **`elm327-uds-codec`**: traducción pura bytes UDS crudos ↔ comandos/respuestas ELM327 ASCII-hex, aislada de la capa de transporte BLE real vía `IDeviceConnector`/`BleBytePipe`. Reutilizable si en el futuro se soporta otro dongle ELM327-compatible con un pipe BLE distinto (solo cambiaría la implementación concreta de `BleBytePipe`, no el codec).
3. **`deterministic-slice-of-hardware-spike`** (patrón de proceso, no de código): cuando una SPEC mezcla un spike de hardware con lógica determinista, descoper explícitamente en una sección "Reconciliación de alcance", orquestar solo la porción testeable sin hardware, y mantener la SPEC en `active/` (parcial) en vez de `completed/` hasta que el spike real cierre el resto.

### Acción sobre CLAUDE.md / templates
Ver sección "Cambios aplicados al workflow" añadida en `docs/RETROSPECTIVE.md` — se editó `CLAUDE.md` §4.1 (nuevo datapoint de calibración) y §4.2 (sanity check cross-proyecto + precedente de spike/hardware). Ambos cambios se consideran de impacto medio (documentan un patrón ya ejecutado, no alteran reglas de negocio ni el set de agentes) y se aplicaron directamente.
