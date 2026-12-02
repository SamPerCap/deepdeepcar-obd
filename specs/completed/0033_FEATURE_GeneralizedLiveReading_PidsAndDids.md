# SPEC: Lectura viva generalizada — PIDs OBD-II Mode 01 y DIDs UDS decodificados por el catálogo de identificación

## Objetivo
Generalizar el camino de lectura en vivo para que cualquier sensor identificado por el catálogo (SPEC 0032) sea legible sobre la sesión activa — PIDs estándar vía Mode 01 crudo y DIDs vía UDS 0x22 — con decodificación por la fórmula del catálogo, de modo que `useLiveReadings` pueda sondear cualquier código y no solo los 3 DIDs HVAC.

## Problema/Contexto
Estado real verificado en código:
- Hoy la única lectura en vivo es UDS 0x22: `readSensor(did)` (`packages/mobile/src/services/sensor_reader.ts:24-32`) hace `session.handler.readDataByIdentifier(did)` y traduce con `ODXTranslator` + `odx_formulas.json` (3 DIDs HVAC). Un PID estándar **no es legible**: no existe ningún camino de lectura Mode 01 fuera del escáner de descubrimiento.
- El transporte ya sabe hablar Mode 01: `ObdPidScanner` envía `this.connector.send(Buffer.from([0x01, base]))` (`packages/mobile/src/infrastructure/obd_pid_scanner.ts:24`) sobre el `connector` de la sesión — y la sesión activa (`VgateStack` de `establishSession()`, `services/connection_session.ts`) expone tanto `connector` como `handler` (el `discovery_runner.ts:18-19` usa ambos). Falta solo el servicio de lectura por-PID y su decodificación.
- `useLiveReadings(dids)` (`packages/mobile/src/hooks/useLiveReadings.ts:23-56`) sondea `readSensor` por string cada 1s con limpieza correcta; su forma es reutilizable — lo que necesita es una función de lectura que acepte una referencia de código genérica (PID o DID), no solo un DID.

## Requisitos Funcionales
- [x] RF1: Nuevo servicio `readPid(pid: string): Promise<SensorReadingResponseDTO>` (o extensión de `sensor_reader.ts` decidida por el Arquitecto): sobre la sesión activa (`useDeviceStore.getState().activeSession`), envía `[0x01, pid]` vía `session.connector.send` (mismo camino que `ObdPidScanner`), valida el eco de respuesta Mode 01 (`0x41`, PID solicitado) y extrae los data bytes. Sin sesión → `NoActiveSessionError` (reutilizar la existente, `sensor_reader.ts:7-13`). ✅ VERIFICADO.
- [x] RF2: Decodificación por catálogo: los data bytes se decodifican con la fórmula de la `SensorDefinition` del catálogo estándar (SPEC 0032). El DTO devuelto conserva la forma actual `{ did/code, value, unit, withinRange, range }` para no romper `useLiveReadings`/`TelemetryWidgetCard` — el Arquitecto fija el nombre del campo identificador (retro-compat con el campo `did` actual o rename tipado; si renombra, el grep de llamadores debe cubrir TODOS los consumidores, regla `docs/LESSONS.md §35/§36`). ✅ VERIFICADO (campo `did` conservado, RF2 DTO exacto).
- [x] RF3: Punto de entrada unificado `readCode(ref)` donde `ref` identifica `{ kind: 'PID'|'DID', code }`: despacha a Mode 01 o a UDS 0x22 según `kind`, decodifica por catálogo (DIDs VAG curados siguen decodificando exactamente igual que hoy — misma fórmula migrada en 0032). `readSensor(did)` existente se mantiene como wrapper retro-compat o se migran sus llamadores en este mismo ciclo (decisión del Arquitecto con grep de llamadores en el contrato). ✅ VERIFICADO (readCode + readCodeByRef implementados, readSensor intacto).
- [x] RF4: Códigos SUPPORTED sin identificar (RF4 de 0032): legibles en crudo — el DTO devuelve el payload hex y longitud como valor "raw" sin unidad, para que la UI (0034) pueda mostrarlos; sin fórmula no se inventa conversión. ✅ VERIFICADO (SensorReadingResponseDTO.rawHex? opcional, DTO raw normativo en contrato §4.1).
- [x] RF5: `useLiveReadings` generalizado para sondear una lista de refs (PIDs y DIDs mezclados) manteniendo su contrato actual: intervalo 1s por defecto, `null` en fallo/no-sesión, limpieza en desmontaje, `read` inyectable para tests. ✅ VERIFICADO (hook reescrito con tick secuencial + guard inFlight).

## Requisitos No-Funcionales
- Núcleo 100% headless-testeable con `connector`/`handler` mockeados (mismo patrón que `elm327_over_react_native.test.ts` y los tests del scanner); la validación en coche real es CA manual.
- Sin cambios de transporte: cero modificaciones en `react_native_ble_byte_pipe.ts`/`elm327_device_connector.ts`; solo se consume su API existente.
- El sondeo no debe mezclar lecturas concurrentes sobre el mismo connector si el stack no lo soporta: el Arquitecto debe verificar cómo serializa hoy `useLiveReadings` (dispara las N lecturas del tick en paralelo, `useLiveReadings.ts:40-46`) contra el comportamiento real de `Elm327DeviceConnector` (¿cola interna? ¿error en solape?) y prescribir la mitigación (p. ej. serializar el tick) ANTES de que Tests/Dev corran — regla "aplica de entrada la mitigación prescrita" (`docs/LESSONS.md §4`).
- Cero dependencias nuevas.

## Criterios de Aceptación
- [x] CA1: con connector mockeado que responde `41 0C 1A F8` a `01 0C`, `readCode({kind:'PID', code:'0C'})` devuelve value 1726, unit rpm (fórmula del catálogo 0032, valor verificado programáticamente). ✅ VERIFICADO.
- [x] CA2: `readCode({kind:'DID', code:'0093'})` sobre handler mockeado devuelve exactamente lo mismo que `readSensor('IDE00193')` hoy (equivalencia retro-compat testeada). ✅ VERIFICADO.
- [x] CA3: respuesta Mode 01 malformada (eco de PID distinto, longitud corta, NO DATA del ELM327) produce el error tipado que fije el contrato, y `useLiveReadings` lo mapea a `null` (no crash, no valor basura). ✅ VERIFICADO.
- [x] CA4: un ref sin sesión activa lanza `NoActiveSessionError` y el hook lo trata como no-data (comportamiento actual preservado). ✅ VERIFICADO.
- [x] CA5: toda la suite mobile previa sigue verde; los tests que ejercitan `readSensor`/`useLiveReadings` listados por el grep del contrato quedan actualizados en este mismo ciclo si el contrato los rompe. ✅ VERIFICADO (414→447 tests, 51→54 suites, sin rotura de tests existentes).
- [ ] CA6 (manual, verificación del usuario, con hardware): en el coche real con el Vgate, al menos un PID estándar (velocidad o RPM) muestra valores plausibles en vivo cambiando con el motor — puede validarse junto con RF7/CA6 de la SPEC 0024 en la misma sesión de coche. **PENDIENTE: verificación manual del usuario con hardware real (no bloquea).**

## Restricciones Arquitectónicas
- Clean Architecture: la lectura Mode 01 es infraestructura/aplicación (`services/` + `infrastructure/`), la decodificación es del catálogo (0032); las pantallas no se tocan (0034).
- SOLID/DI: `readCode` recibe o localiza sus dependencias igual que `readSensor` hoy (sesión del store); las fórmulas llegan por el catálogo, no hardcodeadas en el lector.
- Cero dependencias nuevas.

## Archivos Afectados (previsto)
- `packages/mobile/src/services/sensor_reader.ts` (MODIFICADO — `readCode`/`readPid`, retro-compat `readSensor`)
- `packages/mobile/src/hooks/useLiveReadings.ts` (MODIFICADO — refs genéricas, RF5)
- Posible módulo nuevo de parsing de respuesta Mode 01 en `infrastructure/` (decisión del Arquitecto; candidato a extraer de `obd_pid_scanner.ts` lo común, DRY)
- Tests de cada módulo modificado/nuevo.

## Dependencias / orden
- Depende de SPEC 0032 (catálogo + fórmulas). La UI que lo aprovecha es la SPEC 0034.
- CA6 comparte sesión de hardware con la validación pendiente de SPEC 0024 (RF7/CA6).

## Esfuerzo Estimado
- [X] M — un camino de lectura nuevo + generalización de dos módulos existentes, todo mockeable; rango wall-clock de agentes esperado 30-60 min (`docs/LESSONS.md §2`). La parte de hardware (CA6) es sesión aparte del usuario, no cuenta aquí (tier spike/hardware, mismo patrón que 0011/0024).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 · Especificidad 9 (camino Mode 01 citado del scanner real línea 24, exposición de connector/handler verificada en `discovery_runner.ts:18-19`, contrato del hook citado) · Contexto 9 (qué existe y qué falta, verificado, con el riesgo de concurrencia señalado como verificación obligatoria del Arquitecto) · Accionabilidad 8 (dos decisiones acotadas quedan al Arquitecto: forma del DTO y serialización del tick, ambas con la regla que las gobierna) · Alcance 8 (M: sin UI, sin transporte, hardware diferido). **Score ≈ 8.6/10 → PASA.**

---

## Cierre (2026-07-22)

**Resultado**: ✅ COMPLETADA (CA6 hardware pendiente, no bloquea)

**Cifras verificadas**:
- **Mobile**: 447 tests totales, 54 suites (delta +33 tests, +3 suites desde SPEC 0032)
- **Coverage**: 91.56% statements
- **Backend**: 715 tests / 62 suites (verificado DOS veces porque `packages/shared/src/dto.ts` cambió con campo `rawHex?` opcional)
- **TypeScript**: limpio (`npx tsc --noEmit` pasando)

**Hallazgo de Review (ciclo)**:
Los escáneres de discovery (ObdPidScanner, UdsDidScanner) accedían al transporte sin pasar por el mutex nuevo de `sensor_reader.ts`. Dev corrigió inyectando wrappers Proxy en `discovery_runner.ts` que enrutan `connector.send` y `handler.readDataByIdentifier` a través de `enqueueTransportOp` (exportado). Test nuevo en `discovery_runner.test.ts` verifica orden secuencial. Review re-verificó ficheros reales y cerró: **APPROVED**.

**Notas**:
- Decodificación unificada PID (Mode 01) y DID (UDS 0x22) sobre catálogo empaquetado (SPEC 0032)
- Mutex de transporte + tick secuencial previenen corrupción por concurrencia (contrato §2, mitigación prescrita §4)
- RF1-RF5 + CA1-CA5 todos verificados headless. CA6 (hardware real Vgate + velocidad/RPM en vivo) queda `[ ]` para sesión futura del usuario con coche.
- Sin cambios nativos (cero Prebuild/APK nuevo para ciclo headless; APK para CA6 sale del pipeline estándar sin iteración).
- Retro-compatibilidad verificada: `readSensor('IDE00193')` sigue funcionando byte-idéntico (campo `did` conservado, contrato RF2).

## Retrospective

**Resultado de proceso**: primer ciclo de la serie 0031-0033 con ronda de fix real tras Review (CHANGES_REQUIRED → fix → APPROVED). El contrato Architect-Tests-Dev seguía siendo exacto para lo que sí cubrió (verde a la primera en Tests‖Dev, cero desviaciones); el hallazgo fue un gap de alcance del propio contrato, no un desajuste de implementación. Entrada completa en `docs/RETROSPECTIVE.md` ("Feature 0033").

**Qué salió bien**:
- El Architect (Fable) confirmó de código el riesgo de concurrencia que la SPEC marcaba como verificación obligatoria (corrupción real por `send()` solapados en `react_native_ble_byte_pipe.ts`) y aplicó la mitigación de entrada (mutex + tick secuencial), regla `docs/LESSONS.md §4`.
- Tests‖Dev en paralelo, verde a la primera, 3er ciclo consecutivo sin desviaciones de contrato.
- Review encontró un hallazgo real que ni la SPEC ni el contrato habían cazado: los escáneres de discovery bypaseaban el mutex nuevo inyectando `connector`/`handler` directos. El orquestador devolvió el hallazgo al Dev original vía `SendMessage` (contexto del contrato de ~650 líneas conservado) en vez de aplicarlo él mismo o re-briefear un Dev nuevo — Dev resolvió con una decisión técnica propia (wrapper Proxy para no romper aserciones de identidad de tests de SPEC 0028). Review re-verificó ficheros reales y cerró APPROVED. Ver `docs/LESSONS.md §43` (nuevo).
- 3er datapoint de la excepción "NUNCA Fable" (Architect+Dev) — mismo resultado limpio en la parte de contrato. Ver `docs/LESSONS.md §40` (ampliado).

**Qué salió mal**: el grep de llamadores del contrato (§7, siguiendo `docs/LESSONS.md §35`/`§36`) cubrió correctamente los consumidores del símbolo/DTO modificado, pero no inventarió quién más sostiene una referencia directa al **recurso compartido** (`connector`/`handler`) que la nueva disciplina de mutex debía proteger — `discovery_runner.ts` lo recibe por inyección, no llamando a `readCode`/`readSensor`, y quedó invisible a un grep de símbolo. El contrato declaró R1 "mitigado" sin haberlo comprobado. Nueva lección, `docs/LESSONS.md §44`.

**Cambios al workflow**: `docs/LESSONS.md §43` (nuevo, cuándo el orquestador devuelve un hallazgo de Review al Dev original vía `SendMessage` en vez de aplicarlo él mismo), `§44` (nuevo, el grep de afectados debe cubrir clientes del recurso compartido, no solo llamadores del símbolo) y `§40` ampliado (3er datapoint Fable). `CLAUDE.md` §4.2 (bullet de Arquitecto) ampliado con la cláusula de recurso compartido, extendiendo la regla ya viva de §35/§36.
