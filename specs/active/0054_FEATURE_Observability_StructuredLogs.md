# SPEC 0054 — Observability: structured logs, session context and diagnostics bundle

Status: active (partial: AC8 pending manual verification) · Estimated effort: M (1 day) · Depends on: 0044 · Step 0 of roadmap v2 (before 0045-0053)

## Objective

So that in a hot test (car + Vgate) the user can know **when, where and why** something fails, and send it in a single anonymized file. What exists is extended (`lib/logger.ts`, `services/log_repository.ts`, `screens/LogsScreen.tsx`, recording 0044); no second logging system is created.

## Requirements

- **RF1 Context**: `lib/log_context.ts` stores `sessionId` (recording id from 0044, or `null` when not recording) and `connection` (`idle|connecting|connected|error`). The logger merges it into each entry's `meta` (explicit `meta` wins).
- **RF2 ELM327 request**: `infrastructure/ble/logging_byte_pipe.ts:LoggingBleBytePipe` decorates the pipe (always, outermost, outside recording) and emits one entry per `writeAndRead` with an increasing `requestId`, `tx`/`rx` (readable ASCII and hex), `durationMs`. Level `debug` on success, `warn` on timeout/error with the error name.
- **RF3 Unparseable response**: `Elm327DeviceConnector.send` logs `warn` with `rawHex`, `rawText` and the request when `decodeElm327ToUds` throws, and `info` when it re-emits due to an `OK` echo. It rethrows without changing the error.
- **RF4 Read context**: `readCode` logs on failure `{kind, code, mode, error}`.
- **RF5 zod**: `lib/logger.ts:logZodError(tag, error, context)` summarizes `issues` (path + message, max 10). Used when loading the catalog and traces.
- **RF6 Diagnostic decision**: `logDecision(tag, {rule, measured, threshold, result, unit?})` — contract that 0047-0052 will use.
- **RF7 Globals**: `services/global_error_handlers.ts:installGlobalErrorHandlers()` chains `ErrorUtils.setGlobalHandler` (keeps the previous one) and enables Hermes's rejection tracker if it exists. Idempotent. Called in `App.tsx`.
- **RF8 Bundle**: `services/diagnostics_export.ts:exportDiagnosticsBundle()` writes `ddc-bundle-<ts>.json` `{format:'ddc-bundle', version:1, exportedAt, logs, trace}` (trace = latest anonymized recording or `null`) and opens share. Logs anonymized by `lib/log_anonymizer.ts` (17-character valid VIN → `XXXXXXXXXXXXXXXXX`, MAC → `[mac]`, in `message` and in `meta` strings recursively). «Exportar diagnóstico» (Export diagnostics) button in `LogsScreen`.
- **RF9 Retention**: `LOG_MAX_ROWS` 5000 → 20000 (one row per ELM327 request).
- **0044 debt settled here**: the trace anonymizer only masks **positive** responses (`49 02`/`62 F1 90`), and also masks `F18C` (ECU serial number).

## Acceptance criteria

- [x] AC1 An entry emitted with context `{sessionId: 7}` persists `meta.sessionId = 7`.
- [x] AC2 `LoggingBleBytePipe`: two requests → `requestId` 1 and 2; a timeout → `warn` entry with `error: 'TimeoutError'` and rethrows the same error.
- [x] AC3 Response `"ZZ\r>"` → `warn` with `rawHex` and the error propagates.
- [x] AC4 `installGlobalErrorHandlers` records the error and calls the previous handler; two calls do not duplicate.
- [x] AC5 `anonymizeLogs` masks VIN/MAC in `message` and in nested `meta`; does not touch short hex.
- [x] AC6 A negative VIN response (`7F 09 12`) does not become positive; `22F18C` is masked.
- [x] AC7 `buildDiagnosticsBundle` produces the JSON with anonymized logs and trace (pure test).
- [ ] AC8 Export and share from the phone — **manual user verification**.

## Affected files

`lib/logger.ts`, `lib/log_context.ts`, `lib/log_anonymizer.ts`, `lib/trace_anonymizer.ts`, `infrastructure/ble/logging_byte_pipe.ts`, `infrastructure/ble/vgate_stack.ts`, `infrastructure/ble/elm327_device_connector.ts`, `services/sensor_reader.ts`, `services/session_pipe_selector.ts`, `services/global_error_handlers.ts`, `services/diagnostics_export.ts`, `services/log_repository.ts`, `screens/LogsScreen.tsx`, `App.tsx`, `hooks/useConnection.ts`.

## Out of scope

Remote sending, third-party crash reporting (Sentry) — private repo and no cloud by principle.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-11-28)

RF1-RF9 implemented, plus the 0044 anonymizer debt. `errorMeta` lives in `lib/error_meta.ts` (pure) because many tests mock `@/lib/logger` entirely. Tests that exercise the real stack without mocking the logger need `jest.mock('@/services/log_repository')` (the fire-and-forget insert runs after Jest teardown). Unverified on device: export and share (AC8), Hermes rejection tracker in release.
