# SPEC: On-device structured logging + log viewer/exporter

## Objective
Add a structured logger (debug/info/warn/error levels, tagged by subsystem) that persists to SQLite and replaces the existing ad-hoc `console.warn`, plus a "Registros" (Logs) screen (new entry in the `AppHeader` menu) where the user can view and share the app's latest events after trying it on a real device — without depending on a connected cable/Metro.

## Problem/Context
After completing SPECs 0024-0027, the app runs standalone on a real phone with no backend or attached development console. When the user tests it (BLE connection, UDS readings, PID discovery), any failure is currently invisible unless connected over USB with `adb logcat`/Metro — unviable for normal use. Verified in real code (not assumed):

- A grep of `console.log`/`console.warn`/`console.error` in `packages/mobile/src` yields exactly 2 results: `src/hooks/useSensorHistory.ts:14` and `src/services/widget_repository.ts:8`, both with the same pattern `console.warn(\`[<module>] ${op} failed; degrading to in-memory:\`, err)` — ad-hoc fallback logging, unstructured, not persisted, not visible outside a development session.
- There is no logging library in `package.json` (confirmed: no winston/pino/loglevel/react-native-logs/sentry/bugsnag).
- The SQLite pattern is already mature and cheap to replicate: `src/db/database.ts` (`execAsync()` choke-point over `expo-sqlite`, never swallows errors), `src/db/schema.ts` (3 already existing idempotent `CREATE TABLE IF NOT EXISTS` tables: `sensor_readings`, `paired_devices`, `pinned_widgets`).
- `expo-file-system` is not a dependency. `react-native`'s `Share` (core, no new dependency) **is not used anywhere today** — it is the cheapest way to "share logs" without adding `expo-sharing`/`expo-file-system`.
- Already tracked and unfixed finding (`docs/LESSONS.md §31`): `useConnection.ts`'s `reconnect()` has no mutual-exclusion guard against the mount auto-reconnect — exactly the kind of silent real-time failure this logger must make visible (two overlapping BLE connection attempts would leave a trace in the logs once this SPEC exists, even before the bug itself is fixed).

## Functional Requirements
- [x] FR1: Module `src/lib/logger.ts` with `logDebug(tag, message, meta?)` / `logInfo(...)` / `logWarn(...)` / `logError(...)` (common signature: `tag: string`, `message: string`, `meta?: Record<string, unknown>`). Each call is fire-and-forget towards SQLite (never throws — same resilience pattern as `useSensorHistory.persist()`) and also mirrors to `console.*` when `__DEV__` is true (development convenience, does not replace persistence).
- [x] FR2: New SQLite table `app_logs` (`id, level, tag, message, meta` nullable JSON-serialized, `timestamp` epoch ms) + index on `timestamp`, same idempotent pattern as `db/schema.ts`. Retention: purges entries older than 3 days **and** a hard cap of 5000 rows (whichever is reached first) — logs are for active debugging, shorter-lived than sensor readings (7 days).
- [x] FR3: Service `log_repository.ts` (`insertLog`, `getRecentLogs(limit, levelFilter?)`, `purgeOld()`) over the same `execAsync()` of `db/database.ts` — without introducing a second persistence engine.
- [x] FR4: Instrument with the logger the already identified failure/decision points (replacing the 2 existing `console.warn` and adding coverage where there is none today): `connection_session.ts` (connection attempt, success, `connect`/`openSession` failure, cleanup disconnect), `useConnection.ts` (mount auto-reconnect, manual reconnect, result), `ble_scanner.ts` (scan start/end, device found, error), ~~`sensor_reader.ts` (failed read, `NoActiveSessionError`), `useLiveReadings.ts` (polling tick failure), `device_repository.ts`~~/`widget_repository.ts`/`database.ts` (replaces the current `console.warn` with `logWarn`). **Scope reconciliation note (Architect decision, binding — see contract §3):** `sensor_reader.ts`, `useLiveReadings.ts` and `device_repository.ts` were explicitly left **out** — instrumenting the high-frequency polling paths (~1×/s) would evict, through the 5000-row purge, the WARN/ERROR entries the feature exists to preserve; `device_repository.ts` propagates its failures, already covered one level up in `useConnection`. The 3 discrete-event subsystems were fully instrumented. Same note as AC4.
- [x] FR5: New screen `LogsScreen.tsx` (registered in `RootStackParamList`/`RootNavigator` as route `Logs`, new real "Registros" entry in the `AppHeader` menu — extension of the existing menu, same pattern used to activate "Telemetría avanzada" (Advanced telemetry) in SPEC 0026): list of the latest logs (reverse chronological order), level filter chips (Todos/Debug/Info/Warn/Error), each row shows timestamp/tag/message.
- [x] FR6: "Compartir registros" (Share logs) button in `LogsScreen` — uses `Share.share({ message: <plain text of the visible/filtered logs> })` (React Native core API, no new dependency) so the user can send the logs without needing ADB access.

## Non-Functional Requirements
- Zero new dependencies: reuses `expo-sqlite` (already present) and `Share` from `react-native` (core) — no `expo-file-system`/`expo-sharing`/any third-party logging library is added.
- The logger can never be the cause of a crash or a resource leak — every write is fire-and-forget with internal error capture.
- Applies the Revlink tokens from the initial design of `LogsScreen.tsx` (same lesson as SPEC 0028: do not create one more screen with the old palette).
- No `any`, functions ≤20 lines, strict types.
- Does not break any existing test (279 tests today).
- The `meta` attached to each log must never include sensitive data beyond what is already handled in the app (BLE addresses, DIDs, error codes) — there is no user PII in this app, so no additional redaction restriction applies.

## Acceptance Criteria
- [x] AC1: `logDebug/logInfo/logWarn/logError` persist a row in `app_logs` with correct level/tag/message/meta (unit test against the `expo-sqlite` mock already established in SPEC 0026).
- [x] AC2: An internal failure of the logger itself (e.g. SQL fails) never propagates an exception to the caller — test that forces the SQL mock to fail and confirms the call to `logError(...)` does not throw.
- [x] AC3: `purgeOld()` removes entries older than 3 days and respects the 5000-row cap (unit test on the purge query, exact cut-off oracles).
- [x] AC4: `connection_session.ts`/`useConnection.ts`/`ble_scanner.ts`/`sensor_reader.ts` emit at least one log in their success and failure paths (test that spies on the logger and confirms the call, without coupling the test to the exact message text except where the AC explicitly asks for it). **Scope reconciliation note**: 3 discrete-event subsystems were instrumented (`connection_session`, `useConnection`, `ble_scanner`); `sensor_reader` and `useLiveReadings` excluded due to purge-eviction risk in high-frequency polling (~1×/s). Decision documented in contract §3; FR6 (screen + Share button) validates the visibility goal without storage overhead.
- [x] AC5: `LogsScreen` lists the most recent records first; the level filter hides those that do not match (unit test on the pure filter function).
- [x] AC6: The "Registros" link in the `AppHeader` menu navigates to `LogsScreen` (navigation test, same pattern as AC7 of SPEC 0026/0028).
- [x] AC7: "Compartir registros" invokes `Share.share()` with a text containing the currently visible/filtered entries (test with a `Share` mock).
- [x] AC8: Existing tests (279 before this SPEC) remain green.
- [ ] AC9 (manual): on a real device, after using the app (connecting, scanning sensors, a provoked connection failure), the Logs screen shows those events with coherent timestamps — **manual verification by the user, does not block the rest.**

## Architectural Constraints
- Zero new domain logic beyond logging itself — the logger is cross-cutting infrastructure, it does not reinterpret business rules.
- SRP: `logger.ts` (public fire-and-forget API) separate from `log_repository.ts` (SQLite persistence) separate from `LogsScreen.tsx` (presentation).
- OCP: adding a new instrumented subsystem (new tag) must not require touching `logger.ts`/`log_repository.ts` — only adding `logX(tag, ...)` calls where appropriate.
- Does not introduce a second persistence engine (reuses `expo-sqlite`/`db/database.ts`) nor a new sharing library (reuses core `Share`).

## Affected Files (planned)
- `packages/mobile/src/lib/logger.ts` (NEW)
- `packages/mobile/src/services/log_repository.ts` (NEW)
- `packages/mobile/src/db/schema.ts` (MODIFIED — `app_logs` table)
- `packages/mobile/src/screens/LogsScreen.tsx` (NEW)
- `packages/mobile/src/components/AppHeader.tsx` (MODIFIED — new real "Registros" entry)
- `packages/mobile/src/navigation/{types,RootNavigator}.tsx` (MODIFIED — new `Logs` route)
- `packages/mobile/src/services/connection_session.ts`, `hooks/useConnection.ts`, `services/ble_scanner.ts`, `services/sensor_reader.ts`, `hooks/useLiveReadings.ts`, `services/device_repository.ts`, `services/widget_repository.ts`, `db/database.ts` (MODIFIED — instrumentation, replaces the 2 existing `console.warn`)
- Co-located tests for each new/modified file

## Dependencies / order
- Depends on: SPEC 0026 (SQLite pattern `db/database.ts`, to avoid reinventing the query choke-point).
- No strict ordering dependency with SPEC 0028 — orchestratable in any order. It is recommended to orchestrate this SPEC **before** 0028, so the discovery flow is instrumented from its own implementation instead of adding logging afterwards.
- Blocks nothing in the original roadmap; it is a cross-cutting capability explicitly requested by the user for the post-implementation testing/iteration phase.

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~70-100 min nominal (~14-20 min real according to historical calibration) — the logger/repository/screen are small; the bulk of the effort is the instrumentation distributed across ~7 existing files.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, motivated by an explicit user need for the testing phase) · Specificity 8 (exact logger signature, exact SQLite schema, closed list of files to instrument) · Context 9 (verified: current state of ad-hoc logging, absence of dependencies, cross-reference to the already tracked bug in LESSONS §31 as an example of why this is needed) · Actionability 9 (no open decisions, zero new dependencies already decided) · Scope 8 (bounded M, a single cross-cutting purpose, closed list of instrumentation points). **Score ≈ 8.6/10 → PASSES.**
