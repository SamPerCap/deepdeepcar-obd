# Roadmap — Standalone Android App (laptop no longer needed)

**Decision (2026-07-12)**: laptop performance in the real tests was poor. Instead of depending on it, we extrapolate everything already built to a native Android app (React Native/Expo) that runs entirely on the tablet/smartphone — no backend on another machine, consistent with the decision already taken of "a single device, never interconnected" (see `project_single_device_architecture` in memory).

**Extension (2026-07-21)**: the user confirmed that the scope is wider than just "no laptop" — **the only product is the native Android app, period**. Corrected the same day after confusion: this does NOT freeze the self-hosted web dashboard work (SPECs 0012-0021) as if it were dead history — it means that work (Revlink design system, tokens, topnav, telemetry widgets, advanced view, settings/discovery screen) is **ported in full to `packages/mobile`**, never served again through browser/LAN. See §"Phase 5 — Migration of the Revlink design system to mobile" below (new, added 2026-07-21) for the SPEC-by-SPEC breakdown of that port — executed in parallel/after Phases 2-3 already described, reusing the same domain logic (`CodeDiscoveryService` etc.) that those phases already required on-device.

This document lays out the phases. Each phase is an independent SPEC orchestrable with `/orchestrate-feature`, following the same cycle as the rest of the project. It is not itself an executable SPEC — the first real SPEC (0024) is already in `specs/active/` (complete headless core, hardware verification pending).

## What already exists (verified in the code, not assumed)

`packages/mobile` (Expo 49 + React Native 0.72) **is not an empty scaffold** — it has a real base from SPECs 0002/0004/0007/0009, frozen since the repo's "Initial commit":

| Already built | File | State |
|---|---|---|
| Raw BLE scan/connection | `src/services/ble_scanner.ts` | Real (`react-native-ble-plx`), but it only does scan+connect+discoverServices — **it does not speak ELM327/UDS** |
| Screens | `HomeScreen`, `DevicesScreen`, `DashboardScreen` + `RootNavigator` | Real, with tests |
| Visualization components | `Gauge`, `BooleanIndicator`, `LineChart`, `VehicleInfoCard`, `AlertBanner` | Real, with tests |
| 3D viewer | `Vehicle3D.tsx` + `assets/models/seat_ibiza_fr.glb` | Real — **there is already an Ibiza GLB**, unlike the web viewer (SPEC 0016) which still has a placeholder |
| Local persistence | `expo-sqlite`, `src/db/schema.ts` (table `sensor_readings`) | Real, SPEC 0007 |
| API client | `src/services/device_api.ts`, `sensor_api.ts` | Real, but **they speak HTTP to a backend** (`axios` to `http://localhost:3000/...`) — this is the problem to solve |
| Android build | `eas.json` (profile `development` with `developmentClient:true`, profile `preview`/`production` with APK) | Configured, not verified to produce a working build with linked native modules |
| Android permissions | `app.json` already declares `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`/`ACCESS_FINE_LOCATION` | Correct |
| Branding | `app.json`: `name: "Coche"`, `package: "com.coche.obdscanner"` | **Outdated** — the rename to DeepDeepCar (2026-07-10) did not touch `packages/mobile/` |

`packages/backend/src` has ALL the real protocol logic (SPECs 0003, 0011, 0004, 0017), and it is **pure TypeScript with no Node imports** (`fs`/`os`/`path`) except in two specific places — verified with grep, not assumed:

| Module | Reusable as is | Needs adaptation |
|---|---|---|
| `elm327_codec.ts`, `elm327_errors.ts` | ✅ Yes | — |
| `elm327_device_connector.ts` (`Elm327DeviceConnector`) | ✅ Yes — depends on the `BleBytePipe` interface, not on noble directly | — |
| `uds_handler.ts` (`UDSHandler`) | ✅ Yes | — |
| `obd_pid_scanner.ts`, `uds_did_scanner.ts` (scanners) | ✅ Yes | — |
| `odx_translator.ts` | ✅ Yes | — |
| `code_discovery_service.ts` (`CodeDiscoveryService`) | ✅ Yes | — |
| `noble_ble_byte_pipe.ts` (`NobleBleBytePipe`) | ❌ No — uses `@stoprocent/noble`, only valid in Node | **Replaced** by a new `ReactNativeBleBytePipe` on top of `react-native-ble-plx` (same `BleBytePipe` interface) |
| `odx_formula_loader.ts` | ❌ No — uses `fs`/`path` to read `odx_formulas.json` | Replaced by a static `import`/`require` of the JSON (Metro bundles it like any module) |
| `FileCodeCatalogRepository` | ❌ No — uses `fs` | For the sprint MVP: in-memory repo (`Map`). Real SQLite persistence is a fast-follow, does not block the sprint |

**Key conclusion**: the real work is NOT "rewrite everything for Android" — it is writing **one new piece** (`ReactNativeBleBytePipe`) and **rewiring the existing screens** to call the domain services directly instead of doing HTTP to a backend that will no longer exist on this device.

## Phases

**Restructured 2026-07-21** after confirming that the scope is not just "remove the backend/HTTP" — it is porting the visual and functional work of the web track (SPECs 0018-0021) in full to mobile. Phases 2-4 below merge what used to be two separate passes (one functional "wire to the real UDSHandler", another visual "apply Revlink") into one, so as not to rebuild each screen twice.

### Phase 1 — Real BLE transport in React Native (SPEC 0024, in `specs/active/`)
The mobile equivalent of SPEC 0011 (hardware spike). `ReactNativeBleBytePipe implements BleBytePipe` on top of `react-native-ble-plx`, `Elm327DeviceConnector`/`UDSHandler` working unchanged on top of that pipe. **Status: deterministic core complete (115/115 tests), local native build tested (debug + release), verification with the real Vgate pending.** Test screen (`DiagnosticProbeScreen`) already exists for that verification.

### Phase 2 — Revlink design system + navigation shell (new SPEC, mobile equivalent of 0018)
Port the visual tokens (palette, Orbitron/JetBrains Mono typography via `expo-font`), the header/topnav (adapted to a native navigation pattern — probably a custom `@react-navigation` header, not literally a web topnav), the vehicle hero (redesign of `VehicleInfoCard`) and the quick actions — connected to real state (real BLE connection, not simulated), just as the scope reconciliation of the original SPEC 0018 demanded (no invented data: sensors without a real DID show "Sin datos" (No data), not false values).

### Phase 3 — Telemetry: pinnable grid + advanced view (new SPEC, mobile equivalent of 0019+0020, merges the old functional "Phase 3")
Grid of up to 3 pinnable widgets on Home (line/gauge/boolean, reusing the already existing `Gauge.tsx`/`LineChart.tsx`/`BooleanIndicator.tsx` but with the Revlink skin) + advanced telemetry screen (full list, category filter, enlarged chart modal) — all read live via `UDSHandler.readDataByIdentifier()` + direct ODX translator on the device, with no HTTP (`sensor_api.ts`/`device_api.ts` cease to exist or become local wrappers). Pin persistence: `AsyncStorage`/SQLite instead of the web design's `localStorage`.

### Phase 4 — Settings screen / on-device PID-DID discovery (new SPEC, mobile equivalent of 0021, merges the old "Phase 2")
`CodeDiscoveryService` (reused as is, same copy pattern as SPEC 0024) wired directly — no HTTP, no polling: the screen calls `discover()` on the device itself via a hook (existing `useConnection`/`useAutoRefresh` pattern) and renders live progress. Visually, the mobile equivalent of the `#ajustes` screen of the Revlink design (chips/results list, not the `Math.random()` simulation from the original export).

### Phase 5 — Installable build + polish (old "Phase 4") — **CLOSED (2026-07-22, SPEC 0030)**
Native build already tested locally (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease`, both green). Branding fixed (`app.json`: DeepDeepCar / `com.deepdeepcar.obdscanner`). The two pending items (icon, signing) were resolved by a conscious user decision, not by a code change:
- **Icon**: the asset (`packages/mobile/assets/icons/icon.png`) has transparency baked in as opaque pixels instead of real alpha (checkerboard pattern), but visually verified by the user in the real launcher — the defect is not perceptible in practice (the adaptive-icon crops it without showing the checkerboard). With no source PNG with real alpha available, it is decided **not to touch the asset**; it remains a cosmetic improvement deferred with no date, not a blocking pending item.
- **Signing**: it is decided to **stay with debug signing indefinitely** (`signingConfigs.debug`, personal sideload) — a conscious decision, not a gap. If distribution ever goes beyond personal sideload (Play Store, third parties), this is reopened as a new SPEC to generate a real release keystore.

## "Sprint" goal (acceptance criterion for the whole)
The user must be able to install the APK on their phone and have **the full Revlink experience** — not just raw connectivity: navigation shell with the real design, Home with hero + pinnable telemetry widgets showing real Vgate readings, advanced telemetry screen with filter and enlarged chart, and a Settings screen that triggers a real PID/DID discovery against the ECU — all without a laptop, without an external backend, without HTTP. Phase 1 remains the one with the highest technical risk (real hardware); Phases 2-4 are mainly UI + rewiring on top of already existing and tested domain logic.

## Known risks at the outset
- `react-native-ble-plx` on Android has a stricter permission model than noble on Windows (runtime permissions, different depending on Android version) — it may need iteration in Phase 1 just as the laptop spike needed it.
- ~~Native build (Phase 4) has never been verified in this project...~~ **Resolved (2026-07-21)**: `expo prebuild --platform android` + `./gradlew assembleDebug` run locally (Android Studio SDK already installed by the user, no need for EAS) — successful build in 11m17s, `react-native-ble-plx:assembleDebug` links without friction, debug APK generated at `packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (62MB). The `android/` directory is generated (`expo prebuild`), gitignored, not committed — it is regenerated on demand. Still pending: install the APK on a real device and validate RF7 (SPEC 0024) with the Vgate.
- The noble `BleBytePipe` uses Node buffers/`Buffer` — React Native has its own `Buffer` polyfill, generally compatible, but it is the first point to validate in Phase 1.
