# SPEC: Reconexión robusta al ELM327 — resincronizar/drenar para evitar "unparseable hex response OK"

## Objetivo
Que reconectar al adaptador ELM327 tras una desconexión funcione de forma fiable, eliminando el fallo `ELM327: unparseable hex response "OK >"` causado por respuestas sobrantes de la sesión anterior que el primer comando UDS de datos lee desincronizado.

## Problema/Contexto
Bug encontrado probando el APK contra hardware real (Vgate iCar Pro BLE + coche, 2026-07-26): la primera conexión fue bien; tras desconectar e intentar **reconectar**, salta `ELM327: unparseable hex response "OK >"`.

Causa raíz verificada en código:
- `Elm327DeviceConnector.send()` (`packages/mobile/src/infrastructure/ble/elm327_device_connector.ts:59-66`) decodifica **toda** respuesta como hex UDS vía `decodeElm327ToUds`. `"OK"` no es hex → lanza `unparseable hex response "OK"`.
- En cambio `runAtCommand()` (`elm327_device_connector.ts:68-76`) SÍ tolera respuestas de estado: solo busca tokens de error, no decodifica hex. `"OK"` es la respuesta normal de un comando **AT** (p. ej. `ATSH7E0`, `ATE0` del `initSequence`, `elm327_device_connector.ts:19,47-50`).
- Por tanto un `send` UDS de datos recibió una respuesta AT (`"OK"`): **desincronización de respuestas**. Que ocurra solo al reconectar (no en la 1ª conexión) apunta a salida sobrante del ELM327 de la sesión previa, buffereada en el dispositivo/UART, entregada como primera respuesta de notify tras reconectar y consumida por el primer `send` (típicamente el `10 03` de `openSession`).

Contexto adicional: cada reconexión crea un stack nuevo (`createVgateStack` → `ReactNativeBleBytePipe` nuevo), así que no hay estado JS arrastrado; el desfase viene del **dispositivo físico**. Ya existe precedente de limpieza de ruido informativo en `elm327_codec.ts` (`ELM327_NOISE` descarta `SEARCHING...`), pero `"OK"` es una respuesta AT legítima y **no debe tragarse en silencio en contexto de datos** (ocultaría un desync real): la solución correcta es **resincronizar**, no enmascarar.

## Requisitos Funcionales
- [x] RF1: Al (re)conectar, el connector **drena/resincroniza** la salida sobrante del ELM327 antes de la primera lectura de datos, de modo que el primer `send` UDS lea su propia respuesta y no una AT sobrante. El Arquitecto decide el mecanismo (p. ej.: descartar bytes/notify pendientes al abrir el pipe; enviar un comando conocido y consumir hasta un estado limpio; una fase de "flush" en `connect()` antes de marcar `connected`). **Hecho**: método `pipe.drain(quietMs, maxMs)` nuevo (descarta chunks hasta silencio/cap); `connect()` lo llama tras `pipe.open` y antes del init.
- [x] RF2: `disconnect()` (`elm327_device_connector.ts:54-57`) y el ciclo `close()` del pipe (`react_native_ble_byte_pipe.ts`) dejan el transporte totalmente limpio (suscripción notify removida, `pendingChunk` limpiado, flags reseteados) para no arrastrar respuestas entre sesiones — verificar el estado real actual y reforzar si hace falta. **Hecho**: verificado que `close()` ya limpia todo (suscripciones+pendingChunk+flags); cubierto por el test de ciclo connect→disconnect→connect (CA2). Sin cambio de producción necesario.
- [x] RF3: Robustez de lectura de datos ante una respuesta de estado sobrante: si aun así un `send` recibe una respuesta que es claramente un estado AT (`"OK"`) y no datos hex, el connector la trata como **desincronización recuperable** (p. ej. descartándola y releyendo una vez), NO como un `unparseable hex` fatal. El Arquitecto define el límite (una reintento acotado, sin bucles) para no enmascarar un error persistente. **Hecho**: `isStatusEcho("OK")` en `send()` → `drain()` + re-emite UNA vez (`if`, no `while`). Análisis de Arquitecto (contrato): un mero re-send perpetuaría el shift; por eso se drena el frame extra antes de re-emitir.
- [x] RF4: El comportamiento de la 1ª conexión (que ya funciona) y el parseo de respuestas UDS válidas (incluida la limpieza de `SEARCHING...` de la SPEC previa) se conservan intactos. **Hecho**: los 2 tests de integración preexistentes siguen verdes; `decodeElm327ToUds`/tokens/`ELM327_NOISE` sin tocar; `initSequence` por defecto sin cambios.

## Requisitos No-Funcionales
- Núcleo testeable headless con `BleBytePipe`/connector mockeado que simule: (a) una respuesta `"OK"` sobrante como primera respuesta tras reconectar, (b) el ciclo `connect → disconnect → connect`. Sin hardware.
- Cero dependencias nuevas. No romper el patrón "un writeAndRead en vuelo" del ELM327 (request/response estricto).
- No cambiar el `initSequence` por defecto salvo que el mecanismo elegido lo requiera y se justifique.

## Criterios de Aceptación
- [x] CA1: con un pipe mockeado que entrega `"OK\r>"` como primera respuesta tras reconectar y luego la respuesta UDS correcta, `openSession('extended')` **tiene éxito** (no lanza `unparseable hex response`). **Verificado por test** (`elm327_over_react_native.test.ts`, caso reconnect desync + `drain` antes del primer init).
- [x] CA2: el ciclo `connect → disconnect → connect` sobre el mismo connector/pipe deja el transporte consistente: la 2ª conexión funciona igual que la 1ª (suscripción y estado limpios, sin respuestas arrastradas). **Verificado por test** (ciclo connect/disconnect/connect: `pipe.close` llamado, `isConnected()` togglea, 2º connect funciona).
- [x] CA3: una respuesta genuinamente no-hex y persistente (que no es un `"OK"` sobrante puntual) sigue produciendo un error claro (no un bucle infinito ni un cuelgue). **Verificado por test** ("OK" persistente → rechaza `Elm327Error` tras exactamente 2 `writeAndRead`, sin bucle).
- [x] CA4: toda la suite mobile sigue verde; los tests preexistentes de `elm327_device_connector` / `react_native_ble_byte_pipe` / `elm327_over_react_native` afectados se actualizan en el mismo ciclo. **Verificado por el orquestador**: 60 suites / 557 tests verdes, `tsc --noEmit` EXIT 0.
- [x] CA5 (manual, verificación del usuario, con hardware): en el coche real, desconectar y volver a conectar al Vgate funciona sin reiniciar la app ni el adaptador, mostrando el pop-up de "Conexión correcta". **VERIFICADO por el usuario (sesión de hardware Vgate iCar Pro + Seat Ibiza, 2026-07-30): "me he podido reconectar". CA cerrada.**

## Restricciones Arquitectónicas
- Clean Architecture: la resincronización vive en la capa de infraestructura (connector/pipe), no en dominio ni UI. El codec puro (`elm327_codec`) sigue siendo stateless.
- SOLID: el mecanismo de drenaje no acopla el connector a `react-native-ble-plx` (usa la interfaz `BleBytePipe`). Cero dependencias nuevas.

## Archivos Afectados (previsto)
- `packages/mobile/src/infrastructure/ble/elm327_device_connector.ts` (MODIFICADO — resync/flush en connect, robustez en send)
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts` (posible: API de drenaje / verificación de limpieza en close)
- `packages/mobile/src/core/interfaces/ble_byte_pipe.ts` (posible: método de drenaje si el Arquitecto lo añade)
- Tests de los anteriores (ACTUALIZADOS/NUEVOS)

## Dependencias / orden
- Ortogonal a 0036 (descubrimiento) y 0038 (hero); las tres son bugfixes independientes de la sesión de hardware 2026-07-26.
- Comparte sesión de hardware (CA5) con 0024 RF7 / 0033 CA6 / 0034 CA6.

## Esfuerzo Estimado
- [X] S/M — cambio acotado a connector/pipe con incertidumbre de mecanismo (spike ligero: reproducir el desync con mock); rango wall-clock de agentes esperado 30-60 min (`docs/LESSONS.md §2`). La confirmación real es CA manual del usuario.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (síntoma exacto + causa raíz de una frase) · Especificidad 8 (fichero:línea de `send`/`runAtCommand`/`initSequence`; el mecanismo de fix queda al Arquitecto por ser incierto, pero con dirección y límites claros) · Contexto 9 (por qué solo al reconectar; precedente `ELM327_NOISE` y por qué "OK" no se debe tragar) · Accionabilidad 8 (RF1/RF3 dan dirección con guardas; reproducible headless) · Alcance 8 (S/M contenido a la capa de transporte). **Score ≈ 8.4/10 → PASA.**

## Retrospective

**Resultado**: verde a la primera, 0 deltas. Tests (Sonnet) + Dev (Opus) en paralelo sobre ficheros disjuntos. Suite 543→557 (+14), 60 suites, typecheck EXIT 0, cobertura 92.33%. Verificación independiente del orquestador (diffs de producción + suite + typecheck).

**Wall-clock**: Dev ~101s, Tests ~159s (paralelos). Bajo el rango 30-60 min estimado (la SPEC ya avisaba de mayor incertidumbre por ser "spike ligero").

**La decisión de diseño clave — trazar el mecanismo, no el síntoma**: la SPEC dejaba el mecanismo al Arquitecto ("incierto"). La tentación era el fix del síntoma (RF3: "si llega OK, re-lee"). Trazar el desync frame-a-frame reveló que un **mero re-send perpetúa el shift** (consume el "OK" pero deja la respuesta real buffereada para el siguiente comando). Eso forzó el diseño de dos frentes: drenar en `connect()` (mata la raíz) + backstop de resync que **drena antes de re-emitir** (no re-emite a ciegas). Lección reforzada: en un bug de desincronización con estado, arreglar en el punto de lectura perpetúa; hay que drenar/resetear en la fuente. La incertidumbre del "spike" se resolvió con análisis determinista, sin necesitar hardware.

**Otras notas**:
- RF2 resultó ser "verificar, no implementar": el `close()` del pipe ya limpiaba todo (suscripciones+pendingChunk+flags, reforzado por un hallazgo de Review de 0024). Se cubrió con el test de ciclo (CA2) sin código nuevo. Buen ejemplo de RF que se cierra confirmando invariantes existentes.
- Retro-compat sin fricción: `drain` se añadió al interfaz `BleBytePipe` y los timings a `Elm327ConnectorOptions` con defaults; el único ajuste de test preexistente fue añadir `drain: jest.fn()` al mock del connector (predicho por el contrato §0, aterrizó sin sorpresas).

**Reglas vivas**: ninguna nueva a CLAUDE.md. Confirma reglas existentes (contratos exactos = verde a la primera; grep de call-sites/mocks §35/§36; cobertura medida §26; verificación programática del metadata §36). Sin nueva entrada en `docs/LESSONS.md` — el razonamiento "drenar en la fuente vs. parchear en la lectura" queda capturado en el contrato §1 y aquí.
