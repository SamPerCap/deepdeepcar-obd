# SPEC 0054 — Observabilidad: logs estructurados, contexto de sesión y paquete de diagnóstico

Estado: active (parcial: CA8 pendiente de verificación manual) · Esfuerzo estimado: M (1 día) · Depende de: 0044 · Paso 0 del roadmap v2 (antes de 0045-0053)

## Objetivo

Que en una prueba en caliente (coche + Vgate) el usuario pueda saber **cuándo, dónde y por qué** falla algo, y enviarlo en un solo fichero anonimizado. Se extiende lo que existe (`lib/logger.ts`, `services/log_repository.ts`, `screens/LogsScreen.tsx`, grabación 0044); no se crea un segundo sistema de logs.

## Requisitos

- **RF1 Contexto**: `lib/log_context.ts` guarda `sessionId` (id de grabación 0044, o `null` sin grabar) y `connection` (`idle|connecting|connected|error`). El logger lo fusiona en `meta` de cada entrada (`meta` explícito gana).
- **RF2 Petición ELM327**: `infrastructure/ble/logging_byte_pipe.ts:LoggingBleBytePipe` decora el pipe (siempre, más externo que la grabación) y emite una entrada por `writeAndRead` con `requestId` creciente, `tx`/`rx` (ASCII legible y hex), `durationMs`. Nivel `debug` en éxito, `warn` en timeout/error con el nombre del error.
- **RF3 Respuesta no parseable**: `Elm327DeviceConnector.send` loguea `warn` con `rawHex`, `rawText` y la petición cuando `decodeElm327ToUds` lanza, y `info` cuando re-emite por eco `OK`. Relanza sin cambiar el error.
- **RF4 Contexto de lectura**: `readCode` loguea en fallo `{kind, code, mode, error}`.
- **RF5 zod**: `lib/logger.ts:logZodError(tag, error, context)` resume `issues` (path + message, máx 10). Usado en la carga de catálogo y de trazas.
- **RF6 Decisión de diagnóstico**: `logDecision(tag, {rule, measured, threshold, result, unit?})` — contrato que usarán 0047-0052.
- **RF7 Globales**: `services/global_error_handlers.ts:installGlobalErrorHandlers()` encadena `ErrorUtils.setGlobalHandler` (conserva el previo) y activa el tracker de rechazos de Hermes si existe. Idempotente. Se llama en `App.tsx`.
- **RF8 Paquete**: `services/diagnostics_export.ts:exportDiagnosticsBundle()` escribe `ddc-bundle-<ts>.json` `{format:'ddc-bundle', version:1, exportedAt, logs, trace}` (trace = última grabación anonimizada o `null`) y abre compartir. Logs anonimizados por `lib/log_anonymizer.ts` (VIN de 17 caracteres válidos → `XXXXXXXXXXXXXXXXX`, MAC → `[mac]`, en `message` y en strings de `meta` recursivamente). Botón "Exportar diagnóstico" en `LogsScreen`.
- **RF9 Retención**: `LOG_MAX_ROWS` 5000 → 20000 (una fila por petición ELM327).
- **Deuda 0044 saldada aquí**: el anonimizador de trazas solo enmascara respuestas **positivas** (`49 02`/`62 F1 90`), y enmascara también `F18C` (número de serie ECU).

## Criterios de aceptación

- [x] CA1 Una entrada emitida con contexto `{sessionId: 7}` persiste `meta.sessionId = 7`.
- [x] CA2 `LoggingBleBytePipe`: dos peticiones → `requestId` 1 y 2; un timeout → entrada `warn` con `error: 'TimeoutError'` y relanza el mismo error.
- [x] CA3 Respuesta `"ZZ\r>"` → `warn` con `rawHex` y el error se propaga.
- [x] CA4 `installGlobalErrorHandlers` registra el error y llama al handler previo; dos llamadas no duplican.
- [x] CA5 `anonymizeLogs` enmascara VIN/MAC en `message` y en `meta` anidado; no toca hex corto.
- [x] CA6 Respuesta VIN negativa (`7F 09 12`) no se convierte en positiva; `22F18C` se enmascara.
- [x] CA7 `buildDiagnosticsBundle` produce el JSON con logs y traza anonimizados (test puro).
- [ ] CA8 Exportar y compartir desde el teléfono — **verificación manual del usuario**.

## Archivos afectados

`lib/logger.ts`, `lib/log_context.ts`, `lib/log_anonymizer.ts`, `lib/trace_anonymizer.ts`, `infrastructure/ble/logging_byte_pipe.ts`, `infrastructure/ble/vgate_stack.ts`, `infrastructure/ble/elm327_device_connector.ts`, `services/sensor_reader.ts`, `services/session_pipe_selector.ts`, `services/global_error_handlers.ts`, `services/diagnostics_export.ts`, `services/log_repository.ts`, `screens/LogsScreen.tsx`, `App.tsx`, `hooks/useConnection.ts`.

## Fuera de alcance

Envío remoto, crash reporting de terceros (Sentry) — repo privado y sin nube por principio.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 8 → **8.6/10 PASA**

## Notas de cierre (2026-11-28)

Implementado RF1-RF9 y la deuda 0044 del anonimizador. `errorMeta` vive en `lib/error_meta.ts` (puro) porque muchos tests mockean `@/lib/logger` entero. Los tests que ejercen el stack real sin mockear el logger necesitan `jest.mock('@/services/log_repository')` (el insert fire-and-forget corre tras el teardown de Jest). Sin verificar en dispositivo: exportación y compartir (CA8), tracker de rechazos de Hermes en release.
