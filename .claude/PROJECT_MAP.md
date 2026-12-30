# PROJECT_MAP — DeepDeepCar

Last updated: 2026-12-30 · branch `claude/fix-evaluation-f1-f4`, on top of 15c79fd (full history: `.claude/map/history.md`).

Product: Android app (Expo 49 / RN 0.72, TS) that discovers on-device the ECU's PIDs/DIDs via ELM327-BLE (Vgate iCar Pro), identifies them against an offline catalog and shows telemetry. Current roadmap: `specs/PRODUCT_ROADMAP_V2.md`. Commands: see `CLAUDE.md`.

Code root: `packages/mobile/src/` (paths below are relative to it). Tests colocated next to the source (`*.test.ts(x)`; property tests with `fast-check`).

Bounded manual map: `scan_project.py` does not index TypeScript, so `project-index.json` covers almost nothing. Edit by hand.

## 1. Routing table (compact)

Full rows with every symbol and "also look at" list: `.claude/map/routing_full.md`.

| If the task touches… | Start at | Do not touch |
|---|---|---|
| BLE transport (bytes, GATT, timeouts, cut notice) | `infrastructure/ble/react_native_ble_byte_pipe.ts:ReactNativeBleBytePipe` | — |
| Session recording / replay (0044) | `infrastructure/recording/recording_byte_pipe.ts:RecordingBleBytePipe` | ELM327 parser |
| `ddc-trace` v1 trace format (JSONL, zod) | `core/value_objects/session_trace.ts:SessionTraceSchema` | — |
| Persistence/retention of recordings, record/demo flags | `services/session_recording_repository.ts:purgeOldRecordings` | — |
| Anonymized export (VIN/date/MAC) | `lib/trace_anonymizer.ts:anonymizeTrace` | — |
| Recordings UI / demo mode | `components/RecordingSettingsSection.tsx:RecordingSettingsSection` | — |
| Synthetic demo trace | `packages/mobile/scripts/generate_demo_trace.js` | editing the JSON by hand |
| ELM327 text ↔ UDS bytes, `>` prompt, multi-frame, multiple ECUs (0045, P1-1) | `infrastructure/ble/elm327_codec.ts:parseElm327Messages` | — |
| ELM327 connection/handshake (AT, drain), retries (0045), 7DF/7E0 headers (P1-1) | `infrastructure/ble/elm327_device_connector.ts:Elm327DeviceConnector.sendAllEcu` | — |
| Gateway-routed units (SPEC 0061): addressing 710/714/746… through J533 | `infrastructure/ble/elm327_device_connector.ts:Elm327DeviceConnector.selectReceive` | sending ATCRA/ATFC on a 7Ex-only connection (keeps it byte-identical); any write/coding service (research §… |
| Identification card per unit (SPEC 0061: F187/F189/F191/F197/F19E; engine + mode 09 CALID/CVN/0A) | `application/services/unit_identification.ts:identifyUnit` | reading F18C/F17C (identifying) |
| Stack / session assembly (no 10 03, C1) | `services/connection_session.ts:establishSession` | — |
| Connection with visible stages (step 5a) | `services/connection_flow.ts:connectWithStages` | connecting with `establishSession` directly from the UI (without stages); the C2 supervisor does use it (si… |
| BLE cut → reconnection with backoff (C2) | `services/connection_supervisor.ts:ensureConnectionSupervisor` | — |
| Connection state in UI | `hooks/useConnection.ts:useConnection` | — |
| Read a PID/DID (serialized; a single path, P1-9) | `services/sensor_reader.ts:readCode` | direct access to `stack` outside the mutex; creating another catalog parallel to the bundled one |
| Mode 01: request/response | `infrastructure/raw_read_codec.ts:buildMode01Request` | — |
| Several codes per request, link tuning (SPEC 0070) | `services/sensor_reader.ts:readCodesByRef` | packing codes that never answered singly (length unknown: PID 24 decodes 2 of 4 bytes); the hint on 7DF (th… |
| UDS (on-demand session, TesterPresent, 0x22, NRC) | `infrastructure/uds_handler.ts:UDSHandler.ensureSession` | SecurityAccess 0x27 (out of scope, ECU lockout risk) |
| PID/DID discovery, multi-ECU (SPEC 0057) | `application/services/code_discovery_service.ts:CodeDiscoveryService.discoverAll` | `packages/backend/src` (reference only) |
| Protected DIDs: «Reintentar en sesión extendida» (SPEC 0057) | `application/services/extended_session_retry.ts:retryInExtendedSession` | nesting `withTransport`; re-probing NOT_SUPPORTED |
| Persist a discovery report | `services/discovery_repository.ts:saveDiscoveryReport` | — |
| Offline catalog (add PIDs, thresholds) | `infrastructure/obd_standard_catalog.json` | support bitmaps 00/20/40… as entries (`sensor_definition.ts:isSupportBitmapPid`) |
| Pedal travel «Pisado: N %» (SPEC 0059 RF3) | `lib/pedal_travel.ts:pedalTravel` | treating 0x11/0x45/0x47/0x48 as the pedal (they are the throttle plate) |
| Candidate formulas of VAG DIDs (SPEC 0085): confirmed / probable / rejected | `scripts/vag_candidate_decisions.json` | editing the generated file; showing a rejected formula as a value |
| Fault texts (own → generic → VAG) and UDS failure type (SPEC 0086) | `infrastructure/dtc_catalog_loader.ts:describeDtc` | editing `dtc_catalog_generic.json`/`dtc_catalog_vag.json` by hand; VAG texts without a VAG VIN |
| Compare two trips (SPEC 0087) | `lib/trip_compare.ts:compareTrips` | a new sensor unit missing from `SMALLEST_DIFFERENCE` (silently not compared); a difference without shared bins |
| Guided battery test (SPEC 0087) | `application/services/battery_test_service.ts:runBatteryTest` | a missed cranking minimum as good; holding the mutex for a whole step; feeding the drift baseline |
| Emission monitor guide (SPEC 0087) | `lib/monitor_guide.ts:buildMonitorGuide` | speeds, clearing codes or using the phone while driving in the advice |
| Meaning of a sensor (what it is, normal value) | `lib/sensor_meaning.ts:normalRangeText` | hand-written ranges for entries with thresholds |
| Sensor search (SPEC 0068): «Sensores» | `lib/sensor_search.ts:matchesSearch` | a second matcher per screen |
| How a sensor is drawn (SPEC 0068): gauge/line/boolean/value/state/bits, dial range | `vizKind` | shrinking decode `min/max` (they are the validity range); `toFixed + unit` in new screens |
| Fuel litres engine vs cluster (SPEC 0062 RF6) | `lib/fuel_crosscheck.ts:fuelCrossCheckText` | other derived values (out of scope) |
| Per-vehicle sensor correction (SPEC 0079): a car sends a value on the wrong scale | `infrastructure/sensor_corrections.json` | applying a correction anywhere else (screens, alerts, trip export) |
| Fuel level in litres (SPEC 0079) | `lib/fuel_crosscheck.ts:preferFuelLitres` | deriving a percent from litres |
| Decoding formulas | `infrastructure/odx_translator.ts:ODXTranslator` | — |
| Identify discovered codes | `lib/identify_codes.ts:identifyCodes` | — |
| Live reading / refresh | `hooks/useLiveReadings.ts:useLiveReadings` | — |
| Thresholds / state of a reading (Correcto/Revisar/Problema/No disponible, i.e. OK/Check/Problem/Not available) | `lib/sensor_display_catalog.ts:readingTraffic` | loose thresholds in screens or libs (Home had its own copy until 2026-11-30); `lib/sensor_status.ts:classif… |
| Pinned sensors «Fijar en En vivo» (SPEC 0074; star and pin merged) | `store/live_pins_store.ts:useLivePinsStore` | null,small}`; first run migrates once from `widget_repository.ts:readLegacyPins` + `explorer_favorites_repo… |
| Small pins on En vivo and presets (SPEC 0058, 0074) | `lib/quick_access.ts:quickTileRefs` | a second polling loop on Home; polling raw (uncatalogued) codes of other ECUs as telemetry |
| SQLite (tables, migrations, retention) | `db/migrations.ts:MIGRATIONS` | — |
| Internal logs | `services/log_repository.ts:enqueueLog` | — |
| Per-request ELM327 log (requestId, tx/rx, timeout) | `infrastructure/ble/logging_byte_pipe.ts:LoggingBleBytePipe` | — |
| Global errors / promises without catch | `services/global_error_handlers.ts:installGlobalErrorHandlers` | — |
| Trip logging (SPEC 0069; format: `docs/TRIP_FORMAT.md`): «Registro de viaje», every supported sensor over a… | `services/trip_logger.ts:TripLogger` | a second polling path that bypasses `readCode` (the tap would miss it); logging F1xx identification DIDs |
| Background trip / foreground service (SPEC 0078): keeps the trip logging with the screen off or another app… | `services/trip_foreground.ts:startTripForeground` | starting the service outside `startTrip` (Android 12+ forbids starting it from the background); importing t… |
| Background DID sweep across trips (SPEC 0071) | `services/did_sweep_background.ts:installBackgroundSweep` | holding the burst lease across a `pace` sleep; a sweep request outside the `background` lease; leaving a ga… |
| Exploratory DID sweep per unit (SPEC 0065): «Exploración de centralitas» | `application/services/did_sweep_service.ts:runDidSweep` | any service other than 22/3E/10 03; decoding hits here (a later SPEC catalogs them) |
| ECU code dictionary (code → meaning, unit, formula) | `scripts/ecu_dictionary.py:build` | editing the generated files by hand |
| Study trip: identify unknown codes (SPEC 0083) | `lib/study_scheduler.ts:StudyScheduler` | adding a match to the catalog without a second trip |
| Packing limits, slow pins (SPEC 0084) | `services/sensor_reader.ts:strike` | — |
| Trip scheduler start-up and critical signals (SPEC 0082) | `lib/trip_scheduler.ts:TripScheduler` | a fourth `TripTier` (user decision: internal priority only) |
| Trip consumption (SPEC 0081): km, litres and L/100 km of the trip in progress | `lib/trip_consumption.ts:TripConsumption` | estimating litres from MAP/MAF (out of scope: only a measured fuel rate) |
| Diagnostics bundle v6 (SPEC 0064, v4 = SPEC 0065 `context.didSweep`, v5 = SPEC 0071 `didSweep.units`/`backg… | `services/diagnostics_export.ts:exportDiagnosticsBundle` | changing a field without bumping `BUNDLE_VERSION` and the doc |
| Readings windows in the bundle (what the user saw, SPEC 0064 RF5) and navigation log (RF6) | `services/reading_sampler.ts:sampleReading` | a DB write or log row per reading |
| BLE permissions / scan | `services/ble_permissions.ts:ensureBlePermissions` | — |
| Scan list: OBD adapters, «Último usado» (Last used), ghosts | `lib/obd_adapter_ranking.ts:rankScannedDevices` | sorting or filtering in the screen without going through `rankScannedDevices` |
| Android manifest permissions | `../plugins/with_android_permissions.js:applyPermissions` | `src/config/android_permissions_plugin.test.ts` |
| Screens and navigation (4 tabs, SPEC 0072; rules R1-R8 in `docs/research/2026-12-07_ui_architecture.md` §5.2) | `navigation/RootNavigator.tsx:withTabBar` | mounting two segments at once; another own header on stack screens (P1-11); renaming tab routes (breaks `na… |
| En vivo tab (route `Home`, SPEC 0074) | `screens/HomeScreen.tsx:HomeScreen` | fixed texts for state or car (U1); a second loop on Home |
| Demo / simulator without adapter | `services/offline_connect.ts:connectOffline` | — |
| User-facing error messages | `lib/humanize_error.ts:humanizeError` | `String(e)`/`e.message` on screen (U4) |
| Style / Revlink tokens | `theme/tokens.ts:colors` | hand-set font sizes or touch areas below the scale |
| Common visual hierarchy (UI step 7): tab header, sections, cards, «Más info» (More info), collapsed groups | `components/ui/ScreenHeader.tsx:ScreenHeader` | section titles in small mono small-caps; long explanations in plain view (they go in `MoreInfo`); native he… |
| Pressables, motion and empty states (UI step 9) | `components/ui/PressableScale.tsx:PressableScale` | raw react-native `Pressable`; numeric `fontSize`; animating live readings, tabs or scroll |
| State with word + icon + color (U6, step 5b: Correcto / Revisar / Problema / No disponible) | `lib/status_badge.ts:trafficBadge` | color dot without text; verdict with `find` over its own ordering |
| Driving mode (P1-17) and co-pilot mode (SPEC 0060) | `store/driving_store.ts:useDrivingRestricted` | gating a feature on `useDrivingMode` directly (co-pilot mode would not lift it) |
| In-app alerts (P1-18) | `components/InAppAlertBanner.tsx:InAppAlertBanner` | — |
| Read DTCs (03/07/0A) and freeze frame (02) (0046), per ECU (P1-1) | `application/services/dtc_service.ts:readDtcReport` | mode 04 (forbidden; whitelist in `dtc_service.ts:request`) |
| Fault memory of every unit (SPEC 0063) | `application/services/unit_dtc_service.ts:readUnitDtcs` | decoding VAG extended/snapshot data or 5-digit fault numbers; opening a session for 19 (allowed in the defa… |
| Engine self-test results, mode 06 (SPEC 0063) | `application/services/monitor_results_service.ts:readMonitorResults` | — |
| Read-only guard (SPEC 0063 RF3) | `core/constants/read_only_services.ts:assertReadOnlyRequest` | adding a service there without a SPEC (14, 2E, 2F, 31, 27, 11, mode 04 are forbidden) |
| Monitors (PID 01/41) and pre-ITV (0047) | `application/services/pre_itv_service.ts:evaluatePreItv` | — |
| Used-car check: counters since clearing, VIN (0048) | `application/services/used_car_service.ts:evaluateUsedCar` | logging the VIN |
| Guided health check: battery, charging, thermostat, trims (0049) | `application/services/health_check_service.ts:evaluateHealth(samples, profile)` | holding `withTransport` during the whole sampling |
| Voltage thresholds per profile / smart alternator (P1-5, unverified) | `core/constants/voltage_profiles.ts:VOLTAGE_PROFILES` | loose voltage thresholds outside the profile |
| Live alerts (0050) | `application/services/alert_engine.ts:AlertEngine` | `setInterval` (ticks must not overlap) |
| Trip consumption and cost, MAF/speed-density route (0051), lambda and overrun fuel cut (P1-6) | `application/services/fuel_consumption.ts:TripAccumulator` | — |
| Charts and indicators (UI step 8): scales, paths, gauge | `components/LineChart.tsx:LineChart` | fixed `meta.min..max` scales (flat line); joining gaps with a straight line |
| Baseline and drift (0052), sliding window and re-anchoring (P1-7) | `application/services/drift_detection.ts:analyzeDrift(metric, values, { anchorIndex })` | — |
| History (step 3): per-day timeline, detail, replay | `lib/history_timeline.ts:buildTimeline` | recordings list in Settings (moved to History; Settings keeps the switches and the simulator) |
| PDF report (0053) | `lib/report_html.ts:buildReportHtml` | full VIN in the report |
| What the car exposes vs what the app reads (coverage inventory, statuses, totals) | `docs/COVERAGE.md` | hand-edited totals |
| Description / severity of a DTC | `infrastructure/dtc_catalog_loader.ts:describeDtc` | copying copyrighted lists |
| DTC «what do I do now» (P1-19) | `lib/dtc_advice.ts:dtcNextStep` | — |
| Guided health check (U5) | `hooks/useHealthCheck.ts:useHealthCheck` | orchestrating transport inside the screen (P1-10) |
| «Coche» tab (0046-0053, SPEC 0072, 0075): segments Resumen (default; `components/CarSummary.tsx`: compact `… | `screens/HealthScreen.tsx:HealthScreen` | `withTransport` directly in the screen (P1-10) |
| Jest environment (native SQLite, logger leaks) | `packages/mobile/jest.setup.ts` | raising timeouts to mask async effects |
| Lint / CI / coverage (P1-25) | `packages/mobile/.eslintrc.js` | disabling rules without a comment |
| Settings (SPEC 0077: 4 groups Conexión / Coche (voltage profile) / Grabación y demo / Desarrollador (Logs,… | `screens/SettingsScreen.tsx:SettingsScreen` | protocol jargon outside Advanced |
| «Sensores» view = PID/DID Explorer (UI step 4, SPEC 0058; SPEC 0073: the only sensor list, segment of Datos… | `screens/ExplorerScreen.tsx:ExplorerScreen` | replacing `DiagnosticProbeScreen` (it remains in Developer); a sixth tab (see decisions); a second detail s… |
| Driving view (P1-17, SPEC 0073) | `components/DrivingPanel.tsx:DrivingPanel` | a second sensor list (SPEC 0073 removed the En vivo list) |
| Transport access from new features, priority (P1-4) | `services/sensor_reader.ts:withTransport(fn, priority)` | nesting `withTransport` (deadlock) |
| Connect / disconnect / automatic retries | `services/connection_supervisor.ts:releaseConnection` | `establishSession` without releasing first |
| Is this the user's car? (demo, other VIN: nothing stored) | `services/car_data_guard.ts:guestReason` | storing car data without the guard |
| Adapter header / receive filter / flow control out of step with the connector (NO DATA from an ECU that is up) | `infrastructure/ble/elm327_device_connector.ts:Elm327DeviceConnector.resyncAdapter` | calling `pipe.writeAndRead` directly from the connector (use `exchange`) |
| ECU simulator without hardware (scenarios) | `infrastructure/simulation/simulated_ecu_pipe.ts:SimulatedEcuPipe` | other manufacturer UDS DIDs (not modeled: `7F2231`) |

## 2. Layers

Clean Architecture; dependencies point toward `core/`.

- `core/` — pure domain without IO: value objects (`DiscoveredCode`, `SensorValue`, `DiagnosticIdentifier`, `UDSResponse`), ports (`BleBytePipe`, `IDeviceConnector`, `IProtocolHandler`, `ICodeCatalogRepository`), typed exceptions.
- `application/services/` — use cases (today only discovery).
- `infrastructure/` — BLE/ELM327/UDS adapters, codecs, bundled catalog validated with zod.
- `services/` — session wiring, SQLite repositories, sensor reader with mutex.
- `hooks/`, `store/` (zustand), `screens/`, `components/` — presentation. `lib/` — pure presentation logic.

## 3. Invariants


- Every operation on the transport goes through `enqueueTransportOp` (a single ELM327 request in flight; pending ones by priority and then FIFO, P1-4).
- Read-only: every request passes `read_only_services.ts:assertReadOnlyRequest` in the connector before the bus (SPEC 0063). The DID sweep (SPEC 0065) builds only `22 hi lo` and never reads F18C/F17C/F190.
- OBD modes (01/02/03/06/07/09/0A) broadcast on 7DF, except telemetry PID reads once the connection's link tuning found `physicalObd` (SPEC 0070: `sensor_reader` sends them on 7E0; discovery, DTCs, modes 06/09 stay functional); UDS to the physical ECU 7E0, or to the code's own ECU (7E1..7E7, or a gateway unit from `VAG_UNITS`, SPEC 0061) via `send(data, target)` (SPEC 0057). A gateway unit is only addressed with its receive filter set; if the adapter cannot, the request fails with `AdapterUnsupportedError` before touching the bus (never the wrong ECU's data). Responses carry the CAN-ID if the adapter accepted ATH1; otherwise `ecu: null` (P1-1). SPEC 0062: a code of another ECU is identified only by a catalog entry of that same unit (`catalogKey`); only such codes are polled as telemetry, grouped per unit and at most every 2 s; raw codes of other ECUs stay in «Sensores».
- A single sensor catalog, the bundled one (`sensor_catalog_loader`); the VAG odxIds are only aliases that `readCodeByRef` translates (P1-9).
- `application/` and `core/` do not import from `lib/` (except logger/error_meta), `screens/`, `components/`, `hooks/` or `store/` (P1-10).
- `BleBytePipe.writeAndRead` returns bytes up to and including the `>`; the pipe knows nothing about ELM327.
- Connecting does not depend on UDS: `establishSession` only does the ELM327 init; the 10 03 session of each ECU is opened at its first DID read (VAG or raw, SPEC 0057) and, if the ECU rejects it, it continues in the default session. The discovery sweep stays in the default session; only «Reintentar en sesión extendida» re-probes in 10 03. TesterPresent goes through the mutex (audit C1). No SecurityAccess (0x27).
- A single `BleManager` in the app (`getSharedBleManager`); nobody mounts a stack outside `establishSession`/`withTransport` (C3).
- A link cut rejects the in-flight request with `ConnectionError`, clears `activeSession` and the supervisor reconnects (1-2-4-8-16 s); a requested `disconnect()` does not trigger reconnection (C2).
- Read-only: there is no mode 04 nor UDS writes (verified 2026-11-28; the `0x04` in `uds_nrc.ts` are NRCs).
- UDS NRC 0x78 (response pending) followed by the final answer in the same ELM327 exchange: `elm327_codec.ts:withoutSupersededPending` keeps only the final one per ECU (real case: `22 0093` → 7F 22 78 then 7F 22 31).
- On Hermes the connector's responses may arrive as `Uint8Array`: no `readUInt32BE`/`toString('hex')` on them in the read path; bytes by hand (`obd_pid_scanner.ts:collectSupportedPids`, `sensor_reader.ts:rawDto`; tests in Node do not detect it, UI step 4).
- The catalog is validated with zod on load; an invalid JSON must fail in a test.
- Recording never breaks or blocks the connection: sink failures are logged; settings failure → real pipe (SPEC 0044).
- Replay is only used with `address === DEMO_ADDRESS`; a real address never receives synthetic data.
- Every log carries `sessionId` + `connection` from the context; every diagnostic decision is recorded with `logDecision` (rule, measured, threshold, result) (SPEC 0054).
- The recordings purge (max 20, empty ones first) is called only from `selectPipeFactory` when starting a recording (§36). The trips purge (10 trips / 40 MB, crash-left trips closed as `interrupted`) only from `trip_service.ts:startTrip` (SPEC 0069).
- A trip never writes per sample: samples go to SQLite in chunks (one transaction per chunk); the trip file carries raw payloads, never a VIN (F1xx excluded, VIN-like payloads masked) and no absolute time but the start day (SPEC 0069).
- The logs purge runs at startup (`App.tsx` → `runStartupHousekeeping`) and every `LOG_PURGE_EVERY` rows in `flushLogs`; the logger never writes row by row (§36).
- The diagnostics bundle never fails because of one source: a broken recording is skipped, a context field becomes null (logged). Readings reach the bundle only as one aggregated row per 60 s window (`reading_sampler`), never per reading (SPEC 0064).
- Schema: a change = a new migration at the end of `db/migrations.ts`; never edit a published one. `SCHEMA_VERSION` = latest version (tied by a test; v2 = `history_events`, UI step 3; v3 = `unit_identifications`, SPEC 0061; v4 = `trips` + `trip_chunks`, SPEC 0069; v5 = `did_sweep_progress` + `did_sweep_hits` + `did_sweep_chunks`, SPEC 0065). `services/storage.ts` (`sensor_readings`) remains outside the migrations.
- Screens that poll the ECU (Home, Telemetry, Dashboard) pause without focus or in the background (`usePollingActive`); Home also only polls when connected. The trip logger is the only background poller: while a trip runs, a foreground service (SPEC 0078) keeps JS timers alive (RN's `JavaTimerManager` stops them on `onHostPause` unless a Headless JS task is active), so app-level loops (trip, alerts, background DID sweep, supervisor back-off) keep running too; without a trip nothing polls in the background.
- Home asserts nothing that has not been read: no reading → «Aún no has leído el coche» (You haven't read the car yet) / «Sin datos» (No data); the state goes in word + color (block C).
- State is never color only: word + icon (`lib/status_badge.ts`) and `accessibilityLabel` per row (block D, U6).
- An absent, unsupported or unanswered-mode datum is never «Correcto»: it is «No disponible» (grey), and in verdicts grey overrides green (`worstTraffic`: red > amber > grey > green). Applies to check, pre-ITV, used-car, Home, PDF and History (UI step 5b).
- Every connection started from the UI goes through `connectWithStages`: if it fails, it releases the adapter and leaves `connectionProgress` with the failed stage (UI step 5a).
- In Jest no asynchronous effect survives its file: native ExpoSQLite is mocked in `jest.setup.ts` and the logger queue is cancelled in `jest.after-env.ts` (flaky `replay_integration.test.ts`).
- While driving (`useDrivingRestricted`) `DrivingLock` covers the app (navigator kept mounted) and `usePollingActive` is false for every screen except the panel (`underLock`); a native `Modal` draws above the lock, so any new one must hide itself like `ThemedDialog` (SPEC 0088). No reads or discovery are launched and there are no text fields; Telemetry shows 3 large values. The trip in progress continues and can be stopped (P1-17). «Modo copiloto» lifts all of it; it is off at app start and on every connection the user starts (SPEC 0060).
- Every monitor alert also appears in the app (`InAppAlertBanner`), with or without notification permission (P1-18).
- The health check is cancelled if the connection is lost and keeps the screen on only while measuring (U5).
- The manifest declares only the permissions from `plugins/with_android_permissions.js`: legacy BLE and `ACCESS_FINE_LOCATION` with `maxSdkVersion=30`, `BLUETOOTH_SCAN` with `neverForLocation`; it must match `requiredBlePermissions` (P1-23). Adding or removing a permission (including those injected by libraries: `REMOVED`) = touch the plugin, not `app.json`; verify in `android/app/build/intermediates/merged_manifest/release/AndroidManifest.xml`. SPEC 0078 adds `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_CONNECTED_DEVICE`, `WAKE_LOCK` and the `RNBackgroundActionsTask` service element (`foregroundServiceType="connectedDevice"`, not exported).
- Each BLE scan starts with empty `devices` and, while scanning, drops what has not been seen in 10 s (except the selected one): the store is process memory and previously carried over those from earlier scans. By default the list only shows probable OBD adapters (name or UUID FFF0/FFE0/18F0) and the last used.
- A single shell: `AppHeader` only on Home; the rest of the screens use the stack's native header. Logs and BLE Diagnostics hang from Settings.


## 4. Observed conventions

- `snake_case.ts`, components `PascalCase.tsx`, test `Foo.test.ts(x)` alongside.
- DI by constructor (`new Elm327DeviceConnector(pipe)`), injectable factories for tests (`establishSession(address, factory)`).
- Alias `@/` → `packages/mobile/src`.
- Language: code, comments, test names, docs, specs and commit messages in English; user-facing UI text (JSX, labels, Alert texts, messages that reach the screen, catalog names in `infrastructure/*.json`) stays in Spanish, and tests assert it in Spanish.


## 5. Forbidden / frozen zones

- `packages/backend/src` — frozen, only a source of logic to copy. Outside `npm run type-check` and CI (block F); checked with `check.ps1 -Backend`.
- `packages/mobile/android/` — generated by `expo prebuild --clean` (except `local.properties`, §38).
- `docs/design/` — web prototype of the Revlink design (visual reference).
- `coverage/`, `node_modules/`.
- `packages/mobile/assets/traces/demo_gasolina.json` — generated by `scripts/generate_demo_trace.js`.
- `infrastructure/vag_candidate_catalog.json`, `dtc_catalog_generic.json`, `dtc_catalog_vag.json` — generated (see the routing table). `docs/ecu_codes.*` and the totals of `docs/COVERAGE.md` too: CI fails if they are stale.


## 6. Decisions

Full list (one decision per block, with reasons): `.claude/map/decisions.md`.

## 7. Health / debt

See `.claude/ARCHITECTURE_REVIEW.md`.
