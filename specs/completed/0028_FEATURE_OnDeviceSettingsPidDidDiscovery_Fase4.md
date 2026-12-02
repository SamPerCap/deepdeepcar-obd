# SPEC: On-device Settings screen — PID/DID discovery (Phase 4)

## Objective
Activate the "Ajustes" (Settings) link of the `AppHeader` menu (placeholder since SPEC 0025) with a real screen that triggers a PID/DID discovery against the connected ECU, executed entirely on-device — no HTTP, no polling to a backend — reusing `CodeDiscoveryService` (already real and tested in `packages/backend/src`) and the unified BLE+UDS session from SPEC 0026.

## Problem/Context
The roadmap (`specs/ANDROID_MOBILE_ROADMAP.md`, Phase 4) marks this screen as the last functional stretch of the "sprint": home with live telemetry (SPEC 0026) + advanced view (SPEC 0026) + Settings with real discovery. Verified in real code (not assumed):

- `packages/backend/src/application/services/code_discovery_service.ts` (98 lines): `CodeDiscoveryService` (`@injectable()`), injects `IObdPidScanner`, `IUdsDidScanner`, `ICodeCatalogRepository` (pure DIP, no knowledge of HTTP). Public API: `async discover(input: DiscoverInput): Promise<DiscoveryReport>` where `DiscoverInput = { vehicleId: string; ecuAddress?: string (default '7E0'); options?: Partial<DiscoveryOptions>; onProgress?: (p: DidScanProgress) => void }`. Optional PID scan → DID range scan via `didScanner.scanRange(start, end, {delayMs, ecuAddress, signal, onProgress})` → merges with the previously persisted catalog (status priority: `SUPPORTED`>`LOCKED`>`NEGATIVE`>`NOT_SUPPORTED`>`INCONCLUSIVE`, never degrades) → persists via `repository.save(report)` → returns `DiscoveryReport`.
- **Not ported yet**: a grep of `CodeDiscoveryService` under `packages/mobile/src` gives no results — it only exists in `packages/backend/src`.
- `specs/completed/0021_FEATURE_RevlinkPidDiscoverySettings_ScanUI.md` (web precedent): "Iniciar descubrimiento" (Start discovery) button → aggregated progress (scanned/total/found, no TX/RX per frame) → results table (code, name if a known DID, status chip) → "Copiar lista (JSON)" (Copy list (JSON)) button.
- `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` and `packages/mobile/src/services/connection_session.ts` (SPEC 0026): `establishSession(address, factory?)` already wraps connect+openSession with cleanup on partial failure (disconnects if `openSession` fails after a successful `connect`) — a Settings screen must reuse this function, not duplicate the manual try/finally of `DiagnosticProbeScreen`.
- `packages/mobile/src/components/AppHeader.tsx`: `HEADER_MENU_ITEMS` includes `{ key: 'Settings', label: 'Ajustes', placeholder: true }` (line 36), row with `testID="header-menu-item-Settings"` and a "Próximamente" (Coming soon) note (`testID="header-menu-item-Settings-note"`, lines 86-90). `onNavigate('Settings')` is today a documented no-op.
- `RootStackParamList` (types.ts) today registers `Home, Dashboard, Devices, Diagnostic, TelemetryAdvanced` — there is no `Settings` route.

## Scope reconciliation
- **Scanners (`IObdPidScanner`/`IUdsDidScanner`)**: the Architect must verify their portability with the same method SPEC 0026 applied to the ODX chain (grep of `fs`/`path`/`os` imports in `packages/backend/src/infrastructure/obd_pid_scanner.ts` and `uds_did_scanner.ts`) before assuming they are copyable verbatim. If they depend on the already ported `UDSHandler`/`IDeviceConnector` interface (SPEC 0024), they should be so without changes — but it is confirmed, not assumed.
- **Persistence of the discovered catalog**: the original roadmap (2026-07-12) proposed an in-memory `ICodeCatalogRepository` (`Map`) as the sprint MVP, with SQLite as a fast-follow. Given that SPEC 0026 already established a mature SQLite pattern that is cheap to replicate (`db/database.ts`, `paired_devices`/`pinned_widgets` tables), this SPEC **updates that decision**: it persists the discovered catalog in a new SQLite table (`discovered_codes`) from the start — not in memory — so it survives an app restart (the screen's purpose is precisely "remember what this vehicle supports").
- **No automatic re-scan**: discovery is an explicit user action (button), it never triggers on its own. Consistent with the rest of the app (nothing is done without explicit action except the already existing auto-reconnect).

## Functional Requirements
- [x] FR1: Port `CodeDiscoveryService` (and its interfaces `IObdPidScanner`/`IUdsDidScanner`/`ICodeCatalogRepository`, plus the real implementations of the two scanners) to `packages/mobile/src/`, first verifying portability (no `fs`/`node`-only) just as was done with the ODX chain in SPEC 0026.
- [x] FR2: New repository `discovery_repository.ts` (implements `ICodeCatalogRepository`) over SQLite (`expo-sqlite`, same `execAsync`/`db/database.ts` pattern from SPEC 0026) with table `discovered_codes` (code, name nullable, status, last_seen_at) — replaces the original in-memory repo proposal.
- [x] FR3: New screen `SettingsScreen.tsx` (registered in `RootStackParamList`/`RootNavigator` as route `Settings`), activating the "Ajustes" link of the `AppHeader` menu (removes `placeholder: true` from that entry).
- [x] FR4: "Iniciar descubrimiento" button that, using the active session (`activeSession`/`connection_session.ts`, or establishing a new one via `establishSession` if none is alive), invokes `CodeDiscoveryService.discover()` with `onProgress` wired to React state (scanned/total/found live, no HTTP/polling — direct callback, a real advantage of being on-device).
- [x] FR5: Live progress bar/indicator during the scan (scanned/total), disabling the button while `running` is true; if no device is connected, the button is disabled with an explanatory note ("Conecta un dispositivo primero" (Connect a device first)).
- [x] FR6: Results list after discovery (or loaded from `discovery_repository` if there is already a catalog persisted from a previous session): code, name if it is a known DID (cross-referenced with the existing sensor catalog `sensor_catalog.ts` when the code matches), status chip (`SUPPORTED`/`LOCKED`/`NEGATIVE`/`NOT_SUPPORTED`/`INCONCLUSIVE`).
- [x] FR7: "Copiar lista (JSON)" button — uses the React Native/Expo `Clipboard` to copy the serialized report (same purpose as the equivalent web button of SPEC 0021).

## Non-Functional Requirements
- Zero HTTP: `discover()` is invoked directly over the local BLE+UDS session, with no `fetch`/`axios`.
- Reuses `establishSession`/`activeSession` (SPEC 0026) — duplicating the connect→openSession→closeSession→disconnect cycle manually is forbidden (that helper already exists).
- Applies the Revlink tokens (`theme/tokens.ts`) from the initial design of `SettingsScreen.tsx` — one more screen with the old palette that later has to be rethemed is not written (lesson from SPEC 0027).
- No `any`, functions ≤20 lines, strict types.
- Does not break any existing test (279 tests today, SPECs 0002-0027).

## Acceptance Criteria
- [x] AC1: The ported `CodeDiscoveryService` runs a `discover()` with mocked scanners/repository (mock pattern already established in `packages/backend`) and returns a `DiscoveryReport` with the expected state merge (unit test, oracles verifiable against the ported source code itself).
- [x] AC2: `discovery_repository.ts` persists and re-reads the catalog (SQLite round-trip), surviving a remount of the screen.
- [x] AC3: Pressing "Iniciar descubrimiento" invokes `discover()` with the real active session (test with a `connection_session` mock), updates the on-screen progress on each `onProgress` callback, and disables the button while it runs.
- [x] AC4: Without an active session, the button is disabled with the explanatory text — `discover()` is not attempted without a connection.
- [x] AC5: The results show the correct status chip per code, with the sensor name when the code matches `SENSOR_CATALOG`.
- [x] AC6: "Copiar lista (JSON)" copies the serialized report to the clipboard (test with a `Clipboard` mock).
- [x] AC7: The "Ajustes" link of the menu no longer shows "Próximamente" and navigates to `SettingsScreen` (navigation test, same pattern as AC7 of SPEC 0025/0026 for "Telemetría avanzada").
- [x] AC8: Existing tests (279 before this SPEC) remain green.
- [ ] AC9 (manual, hardware): with the real Vgate, discovery finds real ECU codes — manual verification by the user, does not block the rest.

## Architectural Constraints
- Zero new domain logic: `CodeDiscoveryService` and the scanners are ported, not rewritten; the screen is pure presentation orchestration over them.
- SRP: `discovery_repository.ts` (persistence) separate from the screen (presentation) separate from the ported service (domain) — same breakdown as the rest of `packages/mobile/src`.
- `packages/backend/src` is not touched (read/copied, not modified in place), nor `packages/backend/public` (frozen web reference).

## Affected Files (planned)
- `packages/mobile/src/application/services/code_discovery_service.ts` (NEW, ported)
- `packages/mobile/src/core/interfaces/{obd_pid_scanner,uds_did_scanner,code_catalog_repository}.ts` (NEW, ported)
- `packages/mobile/src/infrastructure/{obd_pid_scanner,uds_did_scanner}.ts` (NEW, ported — subject to portability verification by the Architect)
- `packages/mobile/src/services/discovery_repository.ts` (NEW)
- `packages/mobile/src/db/schema.ts` (MODIFIED — `discovered_codes` table)
- `packages/mobile/src/screens/SettingsScreen.tsx` (NEW)
- `packages/mobile/src/components/AppHeader.tsx` (MODIFIED — activates the "Ajustes" link)
- `packages/mobile/src/navigation/{types,RootNavigator}.tsx` (MODIFIED — new `Settings` route)
- Co-located tests for each new/modified file

## Dependencies / order
- Depends on: SPEC 0024 (BLE/UDS transport), SPEC 0026 (`connection_session.ts`/`activeSession`, SQLite pattern `db/database.ts`), SPEC 0025 (`AppHeader` menu, tokens).
- No strict ordering dependency with SPEC 0029 (logging) — they can be orchestrated in any order; if 0029 lands first, this SPEC should instrument the discovery flow with the already existing logger (a trivial additional FR in that case).
- Closes the functional scope of the original roadmap ("Sprint objective" in `ANDROID_MOBILE_ROADMAP.md`) — after this SPEC, Phase 5 is only packaging/polish.

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~80-110 min nominal (~16-22 min real according to historical calibration) — the main risk is the scanner portability verification (may require adaptation, like `odx_formula_loader.ts` in SPEC 0026), the rest is UI + rewiring over already tested logic.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, explicitly closes the original roadmap) · Specificity 8 (exact `CodeDiscoveryService` API cited, SQLite table named, exact files) · Context 9 (verified in real code: existence/absence of previous ports, exact state of the menu placeholder) · Actionability 8 (one explicit and bounded uncertainty point: scanner portability, with the verification method already indicated) · Scope 8 (bounded M, a single purpose, persistence decision already made instead of left open). **Score ≈ 8.4/10 → PASSES.**

## Retrospective
_(Completed by the post-implementation Retrospective Agent)_

**Sequence**: Architect (Opus, verified real portability of the scanners by grepping node-only imports, same method as SPEC 0026) → orchestrator proactively installed `expo-clipboard@~4.3.1` after verifying npm registry reachability → Tests (Sonnet) + Dev (Opus) in parallel against the persisted contract → Review (Sonnet) → Docs (Haiku) → Retrospective (Sonnet).

### What went well
- **Session cutoff with TWO agents at once, recovered without friction**: Tests and Dev hit the session limit almost simultaneously, at the same point of the plan (right before `SettingsScreen`/`AppHeader`/navigation). The orchestrator applied the already established protocol — verify the reset time with `date`, inspect disk with `git status` before relaunching, and use `SendMessage` to resume the same agents instead of launching them from scratch — successfully for both at once. First documented confirmation with two agents cut off simultaneously. See `docs/LESSONS.md §35`.
- Review found and fixed on its own a post-unmount state leak in `SettingsScreen.tsx` (`isMountedRef` guard), and correctly did not "fix" the absence of an explicit SQL transaction in `saveDiscoveryReport` since it was a decision already made by the Architect's contract, not a Dev bug.
- Docs marked FR/AC with evidence and left AC9 (real hardware) unmarked, without fabricating verification (rule of `docs/LESSONS.md §32` respected).

### What went wrong
- **The Architect's contract did not anticipate that extending `initConnectionTables()` with 2 new DDLs would break a pre-existing SPEC 0026 test** (`database.test.ts`, rigid assertion `toHaveLength(3)` on the number of DDL calls). Neither the contract nor the Tests/Dev file plan listed that test as affected. The suite gave 309/310 after integration; the orchestrator diagnosed and fixed the test in ~5 min. New living rule: the Architect must grep pre-existing tests that exercise any shared function/module the contract modifies. See `docs/LESSONS.md §35` and `CLAUDE.md §4.2` (new Architect bullet).
- `docs/PROJECT_METADATA.json` still has outdated project metadata (`name: "Coche"`, `updated: 2026-07-08`, before the rename to DeepDeepCar) — outside the scope of the Docs checklist for this SPEC, flagged as pending debt.

### Verification
- **Mobile tests**: 310/310 after fixing `database.test.ts`.
- **FR/AC**: FR1-FR7 `[x]`, AC1-AC8 `[x]`, AC9 `[ ]` with a manual user verification note (real hardware).
- Full detail: `docs/RETROSPECTIVE.md` (Feature 0028).
