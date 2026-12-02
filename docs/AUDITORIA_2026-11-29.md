# DeepDeepCar Audit — 2026-11-29

Commit `14d6ad5`. Read-only, no changes. Two independent audits (UI/UX and code) consolidated; the P0 findings were checked against the code. Paths are relative to `packages/mobile/src/`.

**Verdict:** the engine is solid (ELM327 codec tested with property tests, read-only guaranteed in code, correct consumption physics and drift statistics, good timer teardown). The product is not: the app behaves like an engineer's tool wearing a consumer-app skin. There are three blocks of real risk: (1) the connection is fragile outside the Ibiza and on BLE drops, (2) Home shows false information, (3) the logger punishes performance.

Tests: 1043/1043 green, line coverage 88%, branch coverage 78.8% (below the 80% threshold: `jest --coverage` fails today).

---

## 1. What is good (do not touch)

- Pure ELM327 codec: ISO-TP, `SEARCHING…`/`BUS INIT`, garbage bytes (`infrastructure/ble/elm327_codec.ts`).
- Retries distinguish transient from permanent failures and drain late responses (`elm327_device_connector.ts:30-34,94`).
- Read-only in code: `READ_ONLY_MODES` (`application/services/dtc_service.ts:45-49`); no path sends 04/14/2E/31/27.
- Physically correct speed-density; integration that discards gaps > 10 s.
- Drift: median/MAD + standard CUSUM with `simple-statistics`.
- GATT auto-discovery, VIN/MAC anonymization, simulator with 6 scenarios.
- UI: near-universal color tokens, BLE permissions handled as actions, clear Spanish DTC severity labels, honest disclaimers.

---

## 2. P0 — risk in real use or confusing for most users

### Connectivity

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| C1 | **Connecting requires the ECU to accept the extended UDS session (10 03).** If it rejects it (non-VAG cars, gateways), the app disconnects and does not even allow reading mode 01. It also does not send TesterPresent: the ECU returns to the default session after ~5 s and the app believes it is still open. | `services/connection_session.ts:30`, `infrastructure/uds_handler.ts:48-53` | Connect with ELM327 + OBD only. Open UDS on demand, only for DIDs, with TesterPresent; if it fails, carry on in OBD mode. | S |
| C2 | **A BLE drop is not detected.** The pipe only lowers a flag; the in-flight request waits 3 s; the store stays "connected"; there is no automatic reconnection. Result: the app looks connected and fills the log with errors. | `infrastructure/ble/react_native_ble_byte_pipe.ts:113-115`, `hooks/useConnection.ts:80-86` | `onDisconnected` event in `BleBytePipe` → reject the current operation, clear the session, "disconnected" state and reconnection with backoff. | M |
| C3 | **Several `BleManager`s at once** (one per connection and another in the scanner) and a diagnostic screen that mounts its own connection outside the mutex. ble-plx advises against more than one. | `infrastructure/ble/vgate_stack.ts:39`, `services/ble_scanner.ts:55`, `screens/DiagnosticProbeScreen.tsx:33-48` | A single shared `BleManager`; remove `DiagnosticProbeScreen` from the release build or route it through `withTransport`. | S |

### Performance and data

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| R1 | **Every log line runs ~12 SQLite transactions** (it recreates the tables before every INSERT) and in release every ELM327 request is logged: ≥8 logs/s ≈ 100 transactions/s. Battery, stutter and wear. | `services/log_repository.ts:48,58,77`, `db/database.ts:35-63` | One-time initialization, batched writes, `debug` level off in release except in "trace mode". | S |
| R2 | **Log purging only runs when the Logs screen is opened.** The table grows without limit if it is never opened. (The comment says a cap of 5,000; the constant is 20,000.) | `screens/LogsScreen.tsx:70`, `services/log_repository.ts:20-21` | Purge on app startup and every N inserts. | S |
| R3 | **Home keeps polling the ECU with other screens open on top.** Everything competes for the same channel (Home + Dashboard at 500 ms + Telemetry + alerts every 5 s); the active screen is slow. | `screens/HomeScreen.tsx:53`, `screens/DashboardScreen.tsx:147` | Pause polling on unfocused screens (`useIsFocused`). | S |

### Product and interface

| # | Problem | Evidence | Fix | Size |
|---|---|---|---|---|
| U1 | **Home lies.** Fixed car "Seat Ibiza 6F", health cards always "sin datos" (no data), and the fixed text "Sin códigos activos. Todo en rango." (No active codes. Everything in range.) even when the warning light is on. A trust and safety problem. | `screens/HomeScreen.tsx:17,22-25,110-116` | Home fed by real data (VIN/last check/alerts/DTC); no data → "Aún no has leído el coche" (You haven't read the car yet) + button. | M |
| U2 | **The first useful result is 10-12 taps away.** Pair → "run discovery in Settings" notice → menu → Settings → discover → menu → Health. Health (the most valuable) is only in an avatar-shaped "DC" menu. | `screens/DevicesScreen.tsx:126`, `components/AppHeader.tsx:32-39,118` | Bottom bar (Home, Health, Live, Settings); automatic discovery after connecting; 3 big buttons on Home: "Leer averías" (Read faults), "Chequeo de 2 min" (2-minute check), "Revisar coche de segunda mano" (Check a used car). | M |
| U3 | **Demo and simulator buried** at the bottom of Settings behind a switch. Anyone without an adapter never sees the value of the app. | `components/RecordingSettingsSection.tsx:91-116` | "Probar sin adaptador" (Try without an adapter) on the empty Home and in Devices; fixed "DEMO" badge in the header. | S |
| U4 | **Raw errors** (`String(e)`, SDK messages, "Probe failed" in English). | `RecordingSettingsSection.tsx:45,62`, `HealthScreen.tsx:60,223,299`, `DevicesScreen.tsx:89,131` | Central `humanizeError()`: timeout / NO DATA / disconnection / permissions → text with an action ("Da el contacto y reintenta" — Turn the ignition on and retry); the detail goes to the log. | S |
| U5 | **The health check does not guide.** Static 13 px instruction; the "start now" moment has to be guessed; no progress bar, no Cancel; if the connection is lost midway, it carries on and yields "sin datos". The screen may turn off. | `screens/HealthScreen.tsx:196-238`, `components/HealthSection.tsx` | Step-by-step wizard: ignition → full-screen "ARRANCA AHORA" (START NOW) with vibration → idle countdown → result; Cancel; abort on disconnect; `expo-keep-awake`. | M |
| U6 | **Status depends on color alone** (10 dp dot in verdicts, checks and DTCs). Color blindness, sunlight and screen readers. | `components/HealthSection.tsx:42-51,86`, `AppHeader.tsx:182` | Icon + word (Bien / Revisar / Problema — OK / Check / Problem) and an `accessibilityLabel` per row. | S |
| U7 | **Settings is pure protocol** ("PIDs/DIDs", "Negativo", "Bloqueado", "Copiar JSON", ECU 7E0). | `screens/SettingsScreen.tsx:17,117,164`, `lib/discovered_code_view.ts:17-23` | "Detectar sensores de mi coche → 38 encontrados" (Detect my car's sensors → 38 found); technical stuff under "Avanzado" (Advanced). | S |

---

## 3. P1 — notable debt

### OBD protocol
- **P1-1 Fixed header `ATSH 7E0` with `ATH0`** (`elm327_device_connector.ts:24-25`): OBD reads go only to the engine ECU (not to 7DF), gearbox/ABS DTCs are not seen, and with several multi-frame responses it is unknown which ECU answered. → `ATH1`, parse the CAN ID (7E8-7EF), 7DF for modes 01/03/07, 7E0 only for UDS. **M**
- **P1-2 Missing ELM327 error tokens** (`BUS ERROR`, `DATA ERROR`, `<RX ERROR`, `FB ERROR`, `LV RESET`, `BUS BUSY`, `ERR9x`) and `?` is detected with `includes` (`elm327_codec.ts:17-24`). Today they are retried as transient. **S**
- **P1-3 Init without `ATAT1` or its own timeout for `ATZ`** (3 s like everything else); slow clones fail to connect. **S**
- **P1-4 Mutex queue without priority**: alerts, health check and live reads wait in arrival order; the mutex is global and survives a reconnection with orphaned operations (`services/sensor_reader.ts:63`). → Per-session `TransportScheduler` with priority (alerts > interactive > live); `p-queue` provides this out of the box. **M**

### Domain
- **P1-5 Voltage thresholds not adapted to the 1.0 TSI** (`health_check_service.ts:21-25`, `alert_engine.ts:40`): its smart alternator drops to ~12.3-12.8 V at cruise as normal → false amber/red and alerts. PID 42 is the module voltage, not the battery terminals voltage. → Thresholds per engine profile, load as a sustained maximum, alert only if < 11.8 V for X s. **S** *(I place it in P1 and not P0 because it is unverified in the car; if confirmed in the first test, it moves up to P0.)*
- **P1-6 Consumption:** always assumes a stoichiometric mixture; during overrun (fuel cut-off) it counts consumption and at full load it underestimates. → PID 44 (commanded lambda) if present, consumption 0 if PID 03 indicates deceleration cut-off, VE calibratable with refuelings. **S**
- **P1-7 Drift:** fixed baseline with the first 10 points forever; the CUSUM accumulates the whole history → seasonal changes will read as drift. → Sliding window and re-anchorable baseline. **S**

### Data and architecture
- **P1-8 No schema migrations:** `SCHEMA_VERSION` is unused; the first new column will break anyone who updates. Two handles to the same DB; DELETE+INSERT outside a transaction (`discovery_repository.ts:59`). → `PRAGMA user_version` + numbered migrations. **S**
- **P1-9 Two sensor catalogs and two read paths** (legacy `lib/sensor_catalog.ts` + bundled catalog; `readSensor` vs `readCode`). → Migrate the `IDE…` pins and delete the legacy path. **M**
- **P1-10 Layers:** the domain imports a UI type (`application/services/drift_detection.ts:2` ← `lib/health_view`); `HealthScreen.tsx` (75-284) orchestrates transport use cases. → `Traffic` to `core/`, orchestration to hooks. **M**

### Interface
- **P1-11 Double, inconsistent navigation:** native header + custom header at the same time in Health and Settings; repeated titles; `handleNavigate` copied in 4 screens. → A single shell. **S**
- **P1-12 Developer elements on Home:** "Probar conexión" (Test connection; asks for a MAC by hand) and a disabled button "Borrar códigos DTC… no implementado" (Clear DTC codes… not implemented) that contradicts the read-only disclaimer. → Remove. **S**
- **P1-13 Legibility in the car:** key texts at 10-13 px, no type scale in the tokens, borders almost invisible in sunlight, disabled buttons with opacity 0.5. → `typography` in `theme/tokens.ts` (body ≥ 14, live values 32-48), more visible borders. **S**
- **P1-14 Gauge without arc or zones and unrounded values** ("13.4500000001 V") (`components/Gauge.tsx:62-70`); `LineChart` with fixed width and no axes (`components/LineChart.tsx:26`). **S**
- **P1-15 Touch targets below 48 dp** (avatar 34 dp, section buttons ~26 dp, chips, recording links) and missing `accessibilityRole`/`State` on rows and buttons. **S**
- **P1-16 Telemetry polls all sensors** (not just the visible ones), re-render per reading, `ScrollView.map` and no `React.memo`. → `FlatList` + poll only what is visible + batch updates. **S**
- **P1-17 Driving safety:** nothing detects that the car is moving. → Driving mode with speed > 5 km/h: 2-3 big values, no lists or text fields. **M**
- **P1-18 Alerts only as a system notification;** if the permission is denied, they are silently lost. → In-app banner + a different vibration per level + what to do ("Para en cuanto sea seguro" — Stop as soon as it is safe). **S**
- **P1-19 DTCs without "what do I do now":** no sorting by severity, no summary ("1 avería grave" — 1 serious fault), "confirmed/pending", "MIL" and "freeze frame" unexplained. Used-car check without buyer advice; VIN not copyable. PDF exportable even when empty. **S**
- **P1-20 Devices:** shows MAC and dBm, does not highlight which one is the OBD adapter, no tips after an empty scan, says "tablet". **S**

### Tooling
- **P1-21 Expo 49 / RN 0.72:** not publishable on Google Play (higher targetSdk required), problems with Android 15/16. → Migration in steps 49→51→52+ with ble-plx 3.x. **L**
- **P1-22 Release APK signed with the debug key.** If the key is changed later, updates will not install over the old one. → Own keystore outside the repo. **S**
- **P1-23 Excess permissions:** precise location always; `neverForLocation` missing on `BLUETOOTH_SCAN`; check `POST_NOTIFICATIONS` (Android 13). **S**
- **P1-24 Dead weight:** `packages/backend` (still compiled in type-check and tests), `docker-compose`, `lerna`, `concurrently`, `detox` without tests. → Archive the backend and remove dependencies. **S**
- **P1-25 No CI, ESLint or Prettier;** the coverage threshold fails and nobody notices. → GitHub Actions + `@typescript-eslint` + `eslint-plugin-react-hooks`. **S**

---

## 4. P2 — polish

- MAC in clear text in local logs (`hooks/useConnection.ts:53`); check that the trace anonymizer covers the header.
- `String(e)` instead of `errorMeta` in connection (the stack trace is lost).
- BLE writes not chunked by MTU (does not fail today: all commands < 20 B).
- `readSupportedPids` should walk bitmaps up to 0xC0.
- No `maxFontSizeMultiplier`: test with a large system font.
- Decimals with a point instead of a comma; scattered texts (not ready for translation); no haptics; no vehicle profile; does not remember or auto-connect to the last adapter; no check history.
- "Estado: OK/Warning/Error" in English; Orbitron and monospace in small texts reduce legibility.

## 5. Missing tests for

BLE drop mid-request (C2), real concurrency in the mutex with latencies, multi-ECU responses with `ATH1`, schema migration, and real SQLite (it is always mocked: that is why R1 is not visible in tests).

---

## 6. Proposed plan (in this order)

| Block | Content | Why first |
|---|---|---|
| **A. Robust connection** | C1, C2, C3, P1-2, P1-3 | Without this, the first test in the car can fail for reasons unrelated to the features. |
| **B. Performance and data** | R1, R2, R3, P1-8 | Cheap (S) and avoids stutter and a DB growing without limit. |
| **C. Truthful Home and first use** | U1, U2, U3, U4, P1-11, P1-12 | What the user sees in the first minute. |
| **D. Guided flows and accessibility** | U5, U6, U7, P1-13…P1-20 | Makes the app usable by non-experts. |
| **E. Diagnostic accuracy** | P1-1, P1-5, P1-6, P1-7 | Better after the first real test, with TSI data. |
| **F. Engineering quality** | P1-4, P1-9, P1-10, P1-24, P1-25, coverage | Foundation to keep growing. |
| **G. Platform** | P1-21, P1-22, P1-23 | Only blocks if publishing on Google Play. |

Each block fits in 1-2 S/M SPECs.

---

## 7. Status of block G (platform, 2026-11-29)

The app is not published on any store (personal APK installed by hand), so block G is trimmed down to what affects that APK.

- **P1-23 done.** `packages/mobile/plugins/with_android_permissions.js` pins the manifest: `BLUETOOTH`/`BLUETOOTH_ADMIN`/`ACCESS_FINE_LOCATION` with `maxSdkVersion=30`, `BLUETOOTH_SCAN` with `neverForLocation`, `BLUETOOTH_CONNECT`, `POST_NOTIFICATIONS`. It removes what the libraries injected and is unused: FCM push, launcher badges, `RECEIVE_BOOT_COMPLETED`, the install referrer, external storage, overlay, approximate location and ble-plx's unbounded location `<uses-permission-sdk-23>`. Verified in the merged manifest of the release APK. `INTERNET`, `VIBRATE`, `ACCESS_NETWORK_STATE` and `WAKE_LOCK` remain (RN/expo-notifications).
- **P1-21 deferred** to `specs/backlog/0055_PLATFORM_ExpoUpgrade.md`: it is three major SDKs with breaking changes in sqlite and ble-plx, and there is no hardware to verify BLE. It is an L.
- **Out of scope because they only serve Google Play:** upload keystore and own signing (P1-22: the APK is still signed with the prebuild template's `debug.keystore`, which is fixed, so updates install over the old one), store-required targetSdk, listing and policies.
- **Unverified:** BLE scanning and connection with `neverForLocation` on a real phone (Android 12+ and ≤ 11), and the notification on Android 13+. The user has to check this.
