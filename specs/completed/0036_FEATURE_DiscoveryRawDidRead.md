# SPEC: El descubrimiento de DIDs lee en crudo (UDS 0x22 directo), sin el codec semántico

## Objetivo
Que el barrido de DIDs del descubrimiento (`UdsDidScanner`) lea cada DID numérico enviando `22 XX XX` en crudo con los 2 bytes del propio DID, en vez de pasar por el `MapDidCodec` semántico (que solo conoce 3 DIDs), para que el auto-descubrimiento funcione contra hardware real sin abortar.

## Problema/Contexto
Bug encontrado probando el APK contra hardware real (Vgate iCar Pro BLE + coche, 2026-07-26): al iniciar el descubrimiento, aborta con **`No UDS byte mapping registered for DID "IDE0000"`**.

Causa raíz verificada en código:
- `UdsDidScanner.probe()` (`packages/mobile/src/infrastructure/uds_did_scanner.ts:50-52`) formatea cada DID numérico `n` como `IDE${hex4}` (`IDE0000`, `IDE0001`…) y lo lee con `this.protocol.readDataByIdentifier('IDE0000')`.
- Ese camino pasa por `UDSHandler.readDataByIdentifier` → `MapDidCodec.encode()` (`packages/mobile/src/infrastructure/did_codec.ts:5-11, 20-27`), que **solo mapea 3 DIDs** (`IDE00193/201/202`) y lanza `UnknownDidError` para cualquier otro.
- El `catch` de `probe()` (`uds_did_scanner.ts:61-67`) solo captura `UDSNegativeResponseError` y `TimeoutError`, así que `UnknownDidError` **propaga y tumba TODO el descubrimiento en el primer DID (0x0000)**.

El propio comentario del fichero (`uds_did_scanner.ts:22-28`) ya documentaba esto como "real-hardware gap deferido a RF-HW": barrer DIDs numéricos arbitrarios necesita un "numeric-passthrough codec / raw-read capability". Esa capacidad **ya existe** desde SPEC 0033: `raw_read_codec.ts` expone `buildUdsReadRequest(hi, lo)` y `parseUdsReadResponse(resp, hi, lo)`, y `sensor_reader.readCode` ya lee DIDs raw vía `session.connector.send(buildUdsReadRequest(hi, lo))` (`sensor_reader.ts:116`). El PID scanner (`obd_pid_scanner.ts`, Mode 01) ya opera en crudo sobre el connector y NO está afectado.

## Requisitos Funcionales
- [x] RF1: `UdsDidScanner` lee cada DID numérico en crudo: construye la petición con `buildUdsReadRequest(hi, lo)` (los 2 bytes del DID = `hi = n >> 8`, `lo = n & 0xFF`) y la envía por el connector (`IDeviceConnector.send`), reutilizando `raw_read_codec` (0033). Ya NO llama a `readDataByIdentifier('IDE####')` ni pasa por `MapDidCodec`. **Hecho.**
- [x] RF2: El scanner pasa a depender del **connector** (raw `send`) en lugar de (o además de) `IProtocolHandler`, igual que `ObdPidScanner` ya recibe `session.connector`. El Arquitecto decide la firma exacta (inyectar el connector, o una función de lectura raw), manteniéndolo testeable con un doble. **Hecho**: constructor `UdsDidScanner(connector: IDeviceConnector)`; interfaz `IUdsDidScanner` (solo `scanRange`) sin cambios.
- [x] RF3: La respuesta se interpreta con `parseUdsReadResponse(resp, hi, lo)`: eco de servicio `0x62` + DID correcto → `SUPPORTED` con `payloadLength`/`sampleBytes` de los datos; respuesta negativa `7F 22 <NRC>` → se sigue clasificando por NRC exactamente igual que hoy (`0x31`→`NOT_SUPPORTED`, `0x33`→`LOCKED`, resto→`NEGATIVE`); timeout → `INCONCLUSIVE`. El Arquitecto verifica que el camino raw **surfacea la respuesta negativa como `UDSNegativeResponseError`** (o el error que `classifyNrc` espera) para que la clasificación no se rompa. **Hecho** (`parseUdsReadResponse` lanza `UDSNegativeResponseError(service, nrc)` con `errorCode`=NRC, justo lo que espera `classifyNrc`). **Extensión de Arquitecto (contrato §1)**: `Elm327Error` (NO DATA / sin respuesta del ECU) → `INCONCLUSIVE`, porque en hardware un DID no soportado suele devolver NO DATA (no `7F` ni timeout) y con el catch original abortaría — necesario para CA5.
- [x] RF4: `discovery_runner.ts` construye el `UdsDidScanner` con el recurso que RF2 fije, manteniendo la serialización por el mutex de transporte (SPEC 0033, `withQueuedTransport`) — el scanner NO debe bypasear la cola (lección `docs/LESSONS.md §44`). **Hecho**: `new UdsDidScanner(withQueuedTransport(session.connector, 'send'))` — ambos scanners enrutan `send` por el mismo `enqueueTransportOp`.
- [x] RF5: `IDE${hex4}` deja de usarse como identidad interna del barrido; el `id` del `DiscoveredCode` sigue siendo el `hex4` de 4 dígitos sin prefijo (`'0000'`, `'0093'`…), sin cambios de contrato de persistencia ni de UI. **Hecho.**

## Requisitos No-Funcionales
- Núcleo 100% headless-testeable con connector/handler mockeados (sin hardware), mismo patrón que `obd_pid_scanner.test.ts`.
- Cero dependencias nuevas. Cero cambios de esquema SQLite ni de formato de `DiscoveredCode`.
- No se toca `MapDidCodec` ni `readDataByIdentifier` (siguen sirviendo a las lecturas semánticas VAG); esta SPEC solo cambia el camino del **barrido de descubrimiento**.

## Criterios de Aceptación
- [x] CA1: con un connector mockeado que responde a `22 00 00`, barrer un rango de DIDs (p. ej. 0x0000–0x0005) **no lanza `UnknownDidError`** y devuelve un `DiscoveredCode` por DID. **Verificado por test** (`uds_did_scanner.test.ts`, barrido 0x0000-0x0005 → 6 codes, sin throw).
- [x] CA2: un DID que responde `62 00 93 <datos>` se clasifica `SUPPORTED` con `payloadLength`/`sampleBytes` correctos; uno que responde `7F 22 31` → `NOT_SUPPORTED`; `7F 22 33` → `LOCKED`; `7F 22 <otro>` → `NEGATIVE`; timeout → `INCONCLUSIVE`. **Verificado por test** (5 casos + el caso NO DATA→INCONCLUSIVE).
- [x] CA3: la petición enviada para el DID `n` son exactamente los bytes `22 hi lo` (verificado sobre el mock del connector). **Verificado por test** (`send.mock.calls` = `[0x22,0x00,0x93]`).
- [x] CA4: toda la suite mobile sigue verde; los tests preexistentes de `uds_did_scanner.test.ts` y de `discovery_runner` se actualizan al nuevo contrato en el mismo ciclo (grep de llamadores obligatorio, `docs/LESSONS.md §35/§36`). **Verificado por el orquestador**: 60 suites / 543 tests verdes, `tsc --noEmit` EXIT 0. Nota (regla §6): `uds_did_scanner.test.ts` NO existía (scanner portado en 0028 sin test unitario) → se CREÓ (cobertura neta), no se actualizó; el único test preexistente tocado fue `discovery_runner.test.ts`.
- [x] CA5 (manual, verificación del usuario, con hardware): en el coche real, "Iniciar descubrimiento" recorre el rango de DIDs sin abortar y lista códigos con sus estados. **VERIFICADO por el usuario (sesión de hardware Vgate + Ibiza, 2026-07-30): el descubrimiento "detectó muchos" sensores sin abortar. CA cerrada. (El bug original era el aborto con `UnknownDidError` en el primer DID; ahora recorre y lista.)**

## Restricciones Arquitectónicas
- Clean Architecture: el scanner es infraestructura; consume el connector (raw) igual que `ObdPidScanner`. `raw_read_codec` es la fuente de construcción/parseo de tramas (reutilización, no duplicar lógica UDS).
- SOLID/DI: el recurso de lectura llega por inyección (testeable con doble). Cero dependencias nuevas.

## Archivos Afectados (previsto)
- `packages/mobile/src/infrastructure/uds_did_scanner.ts` (MODIFICADO — lectura raw)
- `packages/mobile/src/core/interfaces/uds_did_scanner.ts` (posible ajuste de firma/DI)
- `packages/mobile/src/services/discovery_runner.ts` (MODIFICADO — construcción del scanner)
- `packages/mobile/src/infrastructure/uds_did_scanner.test.ts` y tests de `discovery_runner` (ACTUALIZADOS)

## Dependencias / orden
- Depende de la capa raw de SPEC 0033 (`raw_read_codec`), ya completada.
- Desbloquea el descubrimiento real; comparte sesión de hardware (CA5) con las validaciones pendientes 0024 RF7 / 0033 CA6 / 0034 CA6.

## Esfuerzo Estimado
- [X] S/M — cambia el camino de lectura de un scanner + su cableado, reutilizando código existente; rango wall-clock de agentes esperado 25-50 min (`docs/LESSONS.md §2`). La parte de hardware (CA5) es sesión aparte del usuario.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (bug real con síntoma exacto y una frase de objetivo) · Especificidad 9 (fichero:línea de causa raíz y de la solución ya existente; símbolos reales `buildUdsReadRequest`/`parseUdsReadResponse`) · Contexto 9 (el propio código documentaba el gap; capacidad raw ya construida en 0033) · Accionabilidad 8 (una decisión acotada al Arquitecto: firma de inyección del connector) · Alcance 8 (S/M contenido a un scanner). **Score ≈ 8.6/10 → PASA.**

## Retrospective

**Resultado**: verde a la primera, 0 deltas. Tests (Sonnet) + Dev (Opus) en paralelo sobre ficheros disjuntos; ambos aterrizaron con la forma exacta del contrato. Suite 534→543 (+9), 60 suites, typecheck EXIT 0, cobertura 92.23%. Verificación independiente del orquestador (diff de producción + suite + typecheck) confirmó los autoinformes.

**Wall-clock**: Dev ~89s, Tests ~180s (paralelos). Muy por debajo del rango 25-50 min estimado — coherente con la calibración §2 (contar en minutos de agente en paralelo, no en horas-persona).

**Dos observaciones de proceso**:
1. **El fix literal no bastaba para la CA5** — la SPEC enumeraba `7F`/timeout, pero en hardware un DID no soportado devuelve NO DATA (`Elm327Error`), que el `catch` original re-lanzaría → abortaría igual. El Arquitecto lo detectó al trazar la taxonomía de errores del camino raw (`decodeElm327ToUds`) contra el objetivo declarado ("recorrer sin abortar"), y extendió el `catch` a `Elm327Error`→INCONCLUSIVE. Fundamentar la decisión en la CA (no solo en los RF enumerados) fue lo que la habilitó. Confirma "aplica de entrada la mitigación que el diseño ya prescribió" (§4) y el patrón de decisión-de-Arquitecto-documentada de SPEC 0035 §1.
2. **Test-fantasma en "Archivos Afectados"** — la SPEC listaba `uds_did_scanner.test.ts` "a actualizar"; el grep del contrato §0 reveló que NO existía (el scanner se portó en SPEC 0028 sin su test unitario, solo cubierto indirectamente por el mock de interfaz de `code_discovery_service.test.ts`). Se creó nuevo → cobertura neta. Evidencia directa para el §6 (diffear "Archivos Afectados" vs. árbol real antes de orquestar) → ver `docs/LESSONS.md §48`.

**Reglas vivas**: ninguna nueva a CLAUDE.md. Confirma reglas existentes (contratos exactos = verde a la primera; grep de todos los call-sites §35/§36; mutex §44; cobertura medida §26; verificación programática del metadata §36). §48 es evidencia que refuerza el §6 ya propuesto.
