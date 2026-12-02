# SPEC: Transporte BLE real en React Native — ELM327/UDS sin backend externo

## Objetivo
Que la app móvil (`packages/mobile`) conecte de verdad por BLE al Vgate iCar Pro y hable ELM327/UDS con la centralita **sin depender de ningún backend Node en otra máquina** — reutilizando el `Elm327DeviceConnector`/`UDSHandler` ya construidos en `packages/backend`, con un transporte BLE nuevo sobre `react-native-ble-plx` en vez de `@stoprocent/noble`.

## Estado
**COMPLETADA (2026-07-30).** Núcleo determinista (RF1-RF6, CA1-CA5) verde desde 2026-07-20; RF7/CA6 (hardware real) **verificados por el usuario en la sesión con Vgate + Ibiza del 2026-07-30** (la app conectó y leyó en vivo). Concern abierto aparte (no bloquea): precisión de valores vs. pantalla del coche → 0017 RF-HW3 / observación 2026-07-30.
- RF1–RF6, CA1–CA5: ✅ **DONE** (headless, 115 mobile Jest tests verde)
- RF7, CA6: ⏳ **PENDIENTE** (requiere sesión con hardware real: Vgate iCar Pro + Seat Ibiza)

Esta SPEC permanece en `specs/active/` hasta que RF7/CA6 se cierren con el dispositivo físico.

## Problema/Contexto
Decisión del usuario (2026-07-12): el rendimiento del portátil en las pruebas reales fue malo; la app debe poder correr entera en la tablet/smartphone (Android), sin backend externo — ver `specs/ANDROID_MOBILE_ROADMAP.md` (Fase 1) y la memoria de proyecto `project_single_device_architecture`.

Estado real verificado en el código (no supuesto):
- `packages/mobile/src/services/ble_scanner.ts` ya usa `react-native-ble-plx` para escanear/conectar, pero **no habla ELM327** — solo hace `connectToDevice()` + `discoverAllServicesAndCharacteristics()`, sin escribir/leer characteristics con el protocolo real.
- La lógica de protocolo (`packages/backend/src/infrastructure/ble/elm327_codec.ts`, `elm327_device_connector.ts`, `elm327_errors.ts`, `uds_handler.ts`) es **TypeScript puro, sin imports de Node** (`fs`/`os`/`path`) — verificado con grep. `Elm327DeviceConnector` depende de la interfaz `BleBytePipe` (`open`/`close`/`isOpen`/`writeAndRead`), no de noble directamente.
- Lo único acoplado a noble es `NobleBleBytePipe` (`packages/backend/src/infrastructure/ble/noble_ble_byte_pipe.ts`): escanea por MAC (no por UUID de servicio anunciado — los clones ELM327-BLE como el Vgate suelen omitir el servicio FFF0 del paquete de advertising), conecta, descubre el servicio+characteristics RX/TX, se suscribe a notify de RX, y acumula bytes hasta ver el terminador ELM327 `>` (`ELM327_PROMPT_BYTE`, 0x3E) antes de resolver `writeAndRead()`. Como mucho una escritura en vuelo a la vez (ELM327 es estrictamente petición/respuesta).
- `react-native-ble-plx` (ya instalado, `node_modules/react-native-ble-plx` presente) expone una API equivalente: `manager.connectToDevice(id,{timeout})`, `device.discoverAllServicesAndCharacteristics()`, `device.monitorCharacteristicForService(service,char,listener)` (notify), `device.writeCharacteristicWithResponseForService(service,char,base64)` (write) — trabaja con strings base64, no `Buffer` directamente, así que hace falta convertir.

## Requisitos Funcionales
- [x] RF1: `ReactNativeBleBytePipe implements BleBytePipe` (mismo contrato exacto que `NobleBleBytePipe`: `open(address)`, `close()` idempotente, `isOpen()`, `writeAndRead(data: Buffer): Promise<Buffer>`), construido sobre `react-native-ble-plx`. Mismas opciones de configuración que `NobleBleBytePipeOptions` (UUIDs de servicio/characteristics RX/TX, timeouts de scan/write). **Verificado en** `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`.
- [x] RF2: `open(address)` conecta por MAC/id (no por UUID de servicio anunciado, mismo motivo que noble — el Vgate no siempre anuncia FFF0), descubre servicios/characteristics, se suscribe a notify de RX vía `monitorCharacteristicForService`, y expone un único listener persistente que alimenta la promesa pendiente de `writeAndRead`. **Verificado en tests** `react_native_ble_byte_pipe.test.ts` CA1.
- [x] RF3: `writeAndRead(data)` escribe con `writeCharacteristicWithResponseForService` (convirtiendo `Buffer`→base64) y acumula los chunks de notify (convirtiendo base64→`Buffer`) hasta que el buffer acumulado contiene `ELM327_PROMPT_BYTE` (0x3E) — mismo criterio de corte que `NobleBleBytePipe`. Como mucho una escritura en vuelo; timeout configurable que rechaza con un error claro si no llega el terminador. **Verificado en tests** CA2–CA3.
- [x] RF4: `close()` cancela la suscripción de notify y desconecta el dispositivo; idempotente (llamar dos veces no lanza). **Verificado en tests** CA4.
- [x] RF5: `Elm327DeviceConnector` y `UDSHandler` (reutilizados de `packages/backend/src`, **sin modificar su lógica**) funcionan sobre este pipe nuevo sin cambios — la única pieza nueva es el `BleBytePipe` concreto. **Verificado en tests** `elm327_over_react_native.test.ts` (CA5).
- [x] RF6: Los archivos reutilizados (`elm327_codec.ts`, `elm327_errors.ts`, `elm327_device_connector.ts`, `uds_handler.ts`, y las interfaces/value-objects de los que dependen: `device_connector.ts`, `connection_error.ts`, `timeout_error.ts`, `sensor_reading.ts` si aplica) se copian/mueven a un paquete compartido o directamente a `packages/mobile/src` — decisión de Arquitecto: copiados verbatim a `packages/mobile/src` con estructura paralela. **Verificado por contrato** `0024_contract.md` §7 (lista de 19 ficheros).
- [x] RF7: Verificación manual con hardware real (Vgate + Seat Ibiza): `open()` conecta, `UDSHandler.readDataByIdentifier('IDE00193')` devuelve un valor plausible — el equivalente móvil de `probe_vgate.ts`, expuesto como un botón/pantalla mínima de diagnóstico o un script de prueba ejecutable en el emulador/dispositivo. **VERIFICADO por el usuario (2026-07-30): la app (APK release) conectó de verdad al Vgate y leyó datos en vivo con valores+unidad. El transporte standalone (react-native-ble-plx → ELM327 → UDS) funciona end-to-end.**

## Requisitos No-Funcionales
- Sin dependencias nuevas — `react-native-ble-plx` ya está instalado.
- `Elm327DeviceConnector`/`UDSHandler`/`elm327_codec.ts` se reutilizan **sin modificar su lógica interna** (mismo patrón que "contratos exactos" del proyecto) — si algo no compila en el entorno RN (p. ej. `Buffer` global), se resuelve con un polyfill o import explícito, no reescribiendo la lógica de protocolo.
- El núcleo determinista (parsing/acumulación de bytes, criterio de corte por terminador, timeouts) debe ser testeable con Jest + `react-native-ble-plx` mockeado, sin hardware — mismo patrón que `noble_ble_byte_pipe.test.ts` en el backend.
- La verificación con hardware real (RF7) es manual del usuario — no bloquea la orquestación de agentes, se valida en una sesión aparte con el dispositivo físico.

## Criterios de Aceptación
- [x] CA1: `open(address)` con `react-native-ble-plx` mockeado — conecta, descubre characteristics, se suscribe a notify; si no encuentra el servicio/characteristics, lanza `ConnectionError` con mensaje claro (mismo comportamiento que `NobleBleBytePipe`). **Test verificado**: `react_native_ble_byte_pipe.test.ts`.
- [x] CA2: `writeAndRead(data)` con un mock que emite el notify en 2-3 chunks fragmentados (simulando MTU pequeño) — acumula correctamente y resuelve solo cuando el buffer completo contiene el byte `0x3E`, nunca antes. **Test verificado**: ídem CA1.
- [x] CA3: `writeAndRead` con un mock que nunca emite el terminador — rechaza con `TimeoutError` tras el timeout configurado, sin dejar el pipe en estado colgado (una llamada posterior puede reintentar). **Test verificado**: ídem CA1.
- [x] CA4: `close()` llamado dos veces no lanza (idempotente); llamado antes de `open()` tampoco lanza. **Test verificado**: ídem CA1.
- [x] CA5: Con el pipe mockeado inyectado en `Elm327DeviceConnector`, la secuencia completa de inicialización ELM327 (`ATZ`/`ATE0`/`ATSP...`/`ATSH`) + una lectura UDS por `UDSHandler.readDataByIdentifier()` produce el mismo resultado que el test equivalente ya existente en el backend con `NobleBleBytePipe` mockeado — confirma que no se rompió nada al reutilizar la lógica. **Test verificado**: `elm327_over_react_native.test.ts`.
- [x] CA6: (manual, con hardware) `open()` conecta de verdad al Vgate, y una lectura real de `IDE00193` devuelve un valor plausible con unidad — el criterio de "verlo funcionar" que pidió el usuario para el sprint. **VERIFICADO por el usuario (2026-07-30): conectó y leyó datos en vivo con unidad. NOTA: el usuario observó que algunos valores se muestran DISTINTOS a la pantalla del coche → duda de PRECISIÓN del decodificado/mapeo semántico, no del transporte. CA6 pide "valor plausible con unidad" (transporte), que se cumple; la exactitud del valor es un concern separado (0017 RF-HW3 / observación 2026-07-30), no bloquea el cierre de esta SPEC de transporte.**

## Restricciones Arquitectónicas
- SRP/DIP: `ReactNativeBleBytePipe` implementa `BleBytePipe` y nada más sabe que existe `react-native-ble-plx` fuera de esta clase — ni `Elm327DeviceConnector` ni `UDSHandler` deben importar el SDK nativo.
- No se toca `packages/backend/src` — los archivos reutilizados se **copian/mueven** (ver RF6), no se modifican en su ubicación original, para no arriesgar la suite del backend ya verde.
- Si se decide mover código a `packages/shared/src`: solo lógica sin dependencias de Express/Inversify/Node-only; si algo depende de `inversify` (como `Elm327DeviceConnector`, que usa `@injectable`/`@inject`), verificar primero que `inversify` funciona igual en el runtime de Hermes/React Native antes de asumirlo — si da fricción, es aceptable instanciar `Elm327DeviceConnector`/`UDSHandler` sin el contenedor DI en mobile (constructor manual), documentándolo como decisión, no como parche silencioso.

## Archivos Afectados (previsto)
- `packages/mobile/src/services/ble/react_native_ble_byte_pipe.ts` (NUEVO)
- `packages/mobile/src/services/ble/elm327_codec.ts`, `elm327_errors.ts`, `elm327_device_connector.ts`, `uds_handler.ts` (NUEVOS — copiados/adaptados de `packages/backend/src`, o reubicados a `packages/shared/src` si el Arquitecto confirma que no dependen de nada backend-only)
- `packages/mobile/src/core/interfaces/ble_byte_pipe.ts`, `device_connector.ts` (NUEVOS — interfaces copiadas, o compartidas vía `packages/shared`)
- `packages/mobile/src/core/exceptions/connection_error.ts`, `timeout_error.ts` (NUEVOS, copiados)
- `packages/mobile/tests/unit/react_native_ble_byte_pipe.test.ts` (NUEVO)
- `packages/mobile/tests/unit/elm327_over_react_native.test.ts` (NUEVO — CA5, equivalente al test de integración noble+ELM327 del backend)
- `packages/mobile/package.json` (posible: sin cambios si no hace falta ninguna dependencia nueva)

## Dependencias / orden
- Depende de: SPEC 0011 (el conector ELM327/UDS original, del que este parte). Ninguna dependencia con las SPECs 0018-0023 (esas son solo del track web).
- Bloquea: la Fase 2 del roadmap (descubrimiento de PIDs/DIDs on-device) y la Fase 3 (sensores reales en `DashboardScreen`) — ambas necesitan este transporte funcionando primero.
- Ver `specs/ANDROID_MOBILE_ROADMAP.md` para el resto de fases.

## Esfuerzo Estimado
- [X] M/L — mayor incertidumbre que una feature M normal por ser el primer contacto de este proyecto con `react-native-ble-plx` en hardware real (permisos runtime de Android, comportamiento de notify con MTU pequeño). Tier spike/hardware (como SPEC 0011): orquestar primero el núcleo determinista (RF1-RF6, CA1-CA5) headless con el pipe mockeado; RF7/CA6 (hardware real) se valida en sesión aparte con el dispositivo, sin bloquear el resto.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 (objetivo de una frase, contexto de por qué ahora) · Especificidad 9 (contrato exacto tomado del `NobleBleBytePipe` real, firmas y criterio de corte verbatim) · Contexto 9 (verificado con grep qué es reutilizable y qué no, no supuesto) · Accionabilidad 8 (núcleo determinista 100% orquestable sin hardware; solo RF7/CA6 requiere el dispositivo físico) · Alcance 8 (M/L acotado a "un conector nuevo + reutilizar lo existente", el resto del roadmap queda en fases separadas). **Score ≈ 8.4/10 → PASA.**

## Retrospective

**Estado al cierre de esta fase**: núcleo determinista (RF1-RF6, CA1-CA5) completo y verde; RF7/CA6 (hardware real) diferidos a sesión aparte, tal como preveía el propio tier "spike/hardware" de esta SPEC (CLAUDE.md §4.2, mismo patrón que SPEC 0011).

**Cierre (2026-07-30)**: el usuario probó el APK release contra el Vgate + Ibiza reales — conectó, reconectó y leyó telemetría en vivo. RF7/CA6 cerradas; SPEC movida a `specs/completed/`.

### Qué funcionó bien
- **Contrato del Arquitecto antes de Tests+Dev en paralelo, cero deltas**: `specs/active/0024_contract.md` fijó firmas exactas, secuencia de `open()`/`writeAndRead()`/`close()`, tabla de errores por camino de fallo, y — crucialmente — el mock exacto de `react-native-ble-plx` que Tests debía construir (§8 del contrato). Dev reportó cero desviaciones sobre el contrato tras trazar el cierre transitivo de imports; verificado independientemente corriendo la suite mobile completa: 20/20 suites, 115/115 tests verdes (confirmado por el orquestador, no solo autoinforme). Otro datapoint que refuerza la regla "Contratos exactos = verde a la primera" ya existente en CLAUDE.md §4.2 — no enseña nada nuevo, solo la confirma bajo una restricción arquitectónica dura adicional (no tocar `packages/backend/src`).
- **La decisión "copiar todo a mobile, nada a shared" del Arquitecto** resolvió correctamente la tensión entre la preferencia de la SPEC (RF6 "prefiere shared") y la restricción dura de no tocar `packages/backend/src` — documentada como deuda técnica deliberada (copias divergentes backend/mobile), no como parche silencioso.
- **Quitar decoradores Inversify en vez de arriesgar DI bajo Hermes**: decisión de menor riesgo justificada explícitamente (mobile no tiene contenedor DI, los tests del backend ya instancian con `new` directo), coherente con CLAUDE.md §4.2 "err toward the lower-risk option".
- **Review encontró un gap de wiring real, no solo estilo**: `close()` no limpiaba `pendingChunk`, lo que podía dejar que un timeout huérfano de un `writeAndRead()` abandonado interfiriera con una llamada posterior si la misma instancia del pipe se reutiliza tras una reconexión. El orquestador aplicó el fix de una línea (`this.pendingChunk = undefined;` en `close()`) directamente, sin reinvocar Dev/Review, y re-verificó solo el archivo de test afectado (17/17 verde) antes de seguir.
- **Verificación de `docs/index.html` en navegador real, no headless**: dado el historial de este proyecto (LESSONS §23, Docs afirmando falsamente "verificado en navegador"), el orquestador abrió el archivo real, confirmó `document.querySelectorAll('section').length === 26` y capturó la nueva sección renderizando tras clicar su enlace de nav — la verificación determinista, no la narrativa de Docs, es lo que cerró este punto.

### Qué no funcionó / fricción
- Ninguna fricción de proceso nueva en esta fase (Tests/Dev en paralelo sin conflictos de archivo, Review sin iteración de vuelta a Dev, Docs con autoinforme verificable). El único hallazgo real (el `pendingChunk` de `close()`) fue una omisión heredada tanto de la referencia noble original como del propio contrato del Arquitecto (§5.4 del contrato no incluía la limpieza) — ni un fallo de Dev respecto al contrato, ni algo que Tests pudiera haber cazado sin ese caso de reconexión específico en mente.

### Gap detectado, fuera de alcance de esta SPEC
- La suite mobile tiene un gate de cobertura global 80% (`jest.config.js`) que ya fallaba ANTES de esta SPEC (72.2%/73.7%/73.1%/75.3% en baseline vía `git stash`) y sigue sin alcanzar el 80% tras esta SPEC (75.5%/79.6%/76.1%/≥80% funciones) — mejora neta pero no cierra el gate. El comando real que corre `npm test`/CI es `jest` plano, que **no invoca `--coverage`**, así que el gate configurado no se aplica en la práctica día a día. No es una regresión de esta SPEC (la exclusión de cobertura del contrato §6.1 es correcta y necesaria); es deuda técnica preexistente del proyecto. Se registra como evidencia en `docs/LESSONS.md`, no se resuelve aquí.

### Cambios de proceso aplicados
- Ninguno en CLAUDE.md — ver justificación en `docs/LESSONS.md §24`. Evidencia y narrativa completa de esta fase también en `docs/RETROSPECTIVE.md`.
