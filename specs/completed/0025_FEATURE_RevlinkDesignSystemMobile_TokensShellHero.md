# SPEC: Revlink design system + navigation shell (mobile)

## Objective
Port to `packages/mobile` (React Native/Expo) the visual tokens and shell structure that SPEC 0018 already brought to the web (`packages/backend/public`): color palette, typography, header with connection status and menu, vehicle hero with health cards, and quick actions, adapted to the native paradigm (StyleSheet instead of CSS, `@react-navigation` header instead of HTML topnav, modal/action-sheet instead of CSS dropdown), wired to real state, never simulated.

## Problem/Context
Today (2026-07-21) the user installed the first APK with the new screens (`DevicesScreen`, `DiagnosticProbeScreen`) and observed that the app "has absolutely no styling": `HomeScreen.tsx` (73 lines) and `VehicleInfoCard.tsx` (62 lines) are the original screens from the initial scaffold (2026-07-02), with minimal `StyleSheet` and no design system. Meanwhile, the web (`packages/backend/public`) has had the complete Revlink design system since SPEC 0018 (`oklch()` tokens, Orbitron/JetBrains Mono typography, topnav with connection pill and profile menu, hero with health cards in `nodata` state, real quick actions).

After the user's decision that DeepDeepCar is exclusively an Android app (`CLAUDE.md` header, 2026-07-21), and the later correction that "no self-hosted web" means porting the design to mobile, not discarding it (`specs/ANDROID_MOBILE_ROADMAP.md` Phases 2-4, memory `project_single_device_architecture`), this SPEC is the first step: the mobile equivalent of SPEC 0018. There is no new design to invent; it is a port of a feature already completed and proven in production (web), verified in `packages/backend/public/css/app.css` and `packages/backend/public/js/views/topnav.js` (both read in detail for this SPEC, not assumed).

**Real palette to port** (verified in `packages/backend/public/css/app.css`, not the original mockup palette): `oklch()` tokens: `--bg: oklch(13% 0.02 255)`, `--surface: oklch(18% 0.024 255)`, `--fg: oklch(93% 0.01 255)`, `--accent: oklch(78% 0.16 195)` (cyan/teal, matching the app icon already supplied by the user), `--success`/`--warn`/`--danger` analogous, typography `Orbitron` (display) + `JetBrains Mono` (numeric data) via Google Fonts.

## Scope reconciliation (inherited from SPEC 0018, re-read and confirmed applicable to mobile)
- **Vehicle data**: real `VEHICLE_INFO` (Seat Ibiza 6F, MQB A0); already correct in the current `HomeScreen`, kept.
- **Brand**: "DeepDeepCar", never "Coche" nor "REVLINK" (already fixed in `app.json` today).
- **Health cards (battery, engine coolant)**: there is NO real DID for either. They are shown in a permanent **"Sin datos" (No data)** state, same criterion as 0018, never invented data. If a real DID appears via discovery (Phase 4 of the roadmap), this SPEC needs no changes.
- **Alerts panel / clear DTCs**: no DTC reading/clearing is implemented (UDS Mode 03/04). Panel in a permanent empty state; "Borrar códigos DTC" (Clear DTC codes) button disabled with an explanatory text.
- **Quick action "Conectar/Reconectar"**: wired to the real existing logic (`useConnection` hook, `useDeviceStore`), NEVER a simulated `setTimeout`.
- **Quick action "Emparejar nuevo dispositivo"**: navigates to `DevicesScreen` (already built and reachable as of today), reusing its real scan flow; pairing logic is not duplicated.
- **Navigation menu** (equivalent to the web profile dropdown): real links to Home and Devices (they already exist); links to "Telemetría avanzada" (Advanced telemetry) and "Ajustes" (Settings) are visible placeholders but with no destination screen yet; they are activated in Phases 3-4 of the roadmap (future SPECs, they do not block this one). Explicitly document which links are real and which are placeholders, same pattern as 0018 FR2.

## Functional Requirements
- [x] FR1: Create a design tokens module (`packages/mobile/src/theme/tokens.ts`): color constants converted from `oklch()` to hex/rgb values (React Native `StyleSheet` supports neither `oklch()` nor any CSS color function; the conversion must be done with a documented, verifiable oklch→sRGB formula, not eyeballed approximation; the Architect must persist the conversion table in the contract so that Dev and Tests use the same exact values), spacing, radii, and typographic references.
- [x] FR2: Load the `Orbitron` (display) and `JetBrains Mono` (numeric data) fonts via `expo-font`/`@expo-google-fonts` (packages `@expo-google-fonts/orbitron` and `@expo-google-fonts/jetbrains-mono`, the standard Expo pattern for Google Fonts without managing binaries manually), with a loading screen (`useFonts` + `SplashScreen.preventAutoHideAsync()`, standard Expo pattern) while they load.
- [x] FR3: Custom header (equivalent to the web topnav) above `HomeScreen`: "DeepDeepCar" brand + subtitle, connection status pill bound to the real `connectionStatus` of the store (3 visual states: connected/connecting/disconnected, same mapping as the web), menu button that opens a native modal/action-sheet with: Home (real), Dispositivos (Devices; real, navigates to `DevicesScreen`), Telemetría avanzada (placeholder, no destination yet), Ajustes (placeholder, no destination yet), "Cerrar sesión" (Log out) disabled (there is no auth in this project, same as 0018).
- [x] FR4: Redesign of `VehicleInfoCard` (hero): applies the new tokens, link status badge bound to the real connection (not a simulated timer), layout adapted to a mobile screen (not a 1:1 redesign of the web hero, which assumes a wide desktop viewport).
- [x] FR5: Health cards (battery, coolant) in a permanent `nodata` state, with the design's visual pattern (empty bar, "Sin datos" label); new component, does not exist today in mobile.
- [x] FR6: Quick actions (3 buttons/cards): connect/reconnect (real, via `useConnection`), pair new device (navigates to `DevicesScreen`), clear DTC (disabled + explanatory text).
- [x] FR7: Alerts panel in a permanent empty state ("Sin códigos activos. Todo en rango."), with no fake data.
- [ ] FR8 (lower priority, evaluate whether it fits in size M): decorative `scanlines` effect ported with `react-native-svg` (already an existing dependency) as an overlay; **DEFERRED: see §9 of the contract**. It does not block this SPEC; pending work for a later polish SPEC.

## Non-Functional Requirements
- Do not break any existing mobile test (116 tests today: SPECs 0002, 0006, 0007, 0008, 0009, 0024).
- Same pattern already established in the project: pure presentation components, testable with `@testing-library/react-native`, no new domain logic (pure frontend, reuses the existing `useDeviceStore`/`useConnection`).
- No `any`, functions ≤20 lines, strict types (same standard as the rest of `packages/mobile`).
- Portrait-only (already the fixed orientation declared in `app.json`); a viewport matrix like on the web is not required, but verify there is no overflow/clipping on a typical phone screen (about 390×844) and a small tablet (about 768×1024).

## Acceptance Criteria
- [x] AC1: The new color tokens are applied in `HomeScreen`/`VehicleInfoCard`; no hardcoded color from the old palette (`#2f6fed`, `#e8f0fe`, etc. from the current `DevicesScreen.tsx`/`HomeScreen.tsx`) survives in the screens touched by this SPEC; snapshot test or computed-style reading.
- [x] AC2: The header shows "DeepDeepCar" and the connection pill changes visual state when `connectionStatus` changes in the store (test with `@testing-library/react-native`, store mocked in the 3 states).
- [x] AC3: The hero shows "Seat Ibiza 6F"/"MQB A0" (already correct, verify it survives the redesign).
- [x] AC4: The battery/coolant health cards show a visual `nodata` state, with no numeric value; unit test on the pure component.
- [x] AC5: The "Borrar códigos DTC" button is disabled (`disabled`/`accessibilityState.disabled`) with visible or accessible explanatory text.
- [x] AC6: Pressing "Conectar/Reconectar" invokes the real `useConnection` function (mock verified in the test); there is no `setTimeout` simulating the connection.
- [x] AC7: The header menu shows the 4 links + "Cerrar sesión" disabled; pressing "Dispositivos" navigates to `DevicesScreen` (test with mocked navigation, same pattern as `HomeScreen.test.tsx` already uses today for the buttons added in SPEC 0024).
- [x] AC8: No existing test breaks after the change (116/116 + the new ones from this SPEC, all green).
- [ ] AC9 (manual): no visual overflow/clipping on the emulator or a real device at 390×844 and 768×1024; **manual user verification, does not block this SPEC**.

## Architectural Constraints
- Zero new domain logic: the components of this SPEC are pure presentation, they reuse the existing `useDeviceStore`/`useConnection`/`ble_scanner`, and do not call BLE/UDS directly.
- SRP: tokens module separate from the header module, separate from the hero/health-cards module, separate from quick-actions; same per-file breakdown already used in `packages/mobile/src/components/`.
- The oklch→hex conversion table must be persisted in the Architect's contract (this project's "exact contracts" pattern, `CLAUDE.md` §4.2) so that Tests and Dev work on the same values, rather than each recomputing them.
- `packages/backend/public` is not touched (that code continues to exist as is, it is the design reference, and is not modified).

## Affected Files (planned)
- `packages/mobile/src/theme/tokens.ts` (NEW)
- `packages/mobile/src/components/AppHeader.tsx` (NEW: header + pill + menu)
- `packages/mobile/src/components/HealthCard.tsx` (NEW)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFIED: redesign with tokens)
- `packages/mobile/src/screens/HomeScreen.tsx` (MODIFIED: uses `AppHeader`, redesigned quick actions, health cards, alerts panel)
- `packages/mobile/app.json` (possible: fonts via config plugin if `@expo-google-fonts` requires it)
- `packages/mobile/package.json` (NEW deps: `@expo-google-fonts/orbitron`, `@expo-google-fonts/jetbrains-mono`; `expo-splash-screen` has been added since today)
- Corresponding co-located tests (`*.test.tsx` next to each new component, pattern already established in `packages/mobile`)

## Dependencies / order
- Depends on: SPEC 0024 (BLE transport; already in `specs/active/`, it does not block this since this SPEC is presentation only), SPEC 0018 (design reference, completed).
- Blocks: Phases 3-4 of the roadmap (`specs/ANDROID_MOBILE_ROADMAP.md`): pinnable telemetry grid, advanced view, settings/discovery screen; all inherit these tokens and this SPEC's header, just as 0019-0021 inherited from 0018 on the web.

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~60-90 min nominal (~12-18 min real per the project's historical calibration, `CLAUDE.md` §4.1); it is a port of an already designed and proven feature, the risk is platform adaptation (custom fonts, color conversion), not product design.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, port of an already completed and verified feature) · Specificity 8 (real palette quoted with exact values, clear contracts on what each component reuses) · Context 9 (verified in real code: `app.css`, `topnav.js`, the current `HomeScreen.tsx`, not assumed; includes the reason, direct user feedback after seeing the APK) · Actionability 8 (FR8 explicitly marked negotiable if size M is not enough, avoids blocking) · Scope 8 (M bounded to tokens+shell+hero+quick-actions, just as 0018 was on the web; Phases 3-4 explicitly deferred). **Score ≈ 8.4/10 → PASSES.**
