# SPEC: REVLINK design system — tokens + topnav + Home shell

## Objective
Adopt the visual system of the attached design (`docs/design/Diseño-UI-telemetría-OBD/`) in the existing `#home` view: color/typography tokens, header (topnav) with profile menu, vehicle hero widget and quick actions — connected to real data, without touching the SPA router nor the already-working flows (device connection, 3D viewer).

## Problem/Context
The user attached a complete design (REVLINK) with 3 HTML screens exported by an external design tool. The current web (`packages/backend/public/`) is a single-page SPA with a hash router (`#home`, `#devices`, `#dashboard`) and its own color palette (`css/app.css`, flat hex: `--bg:#0e1116`, `--accent:#2ecc71`...). The design uses a different `oklch()` palette, Orbitron/JetBrains Mono typography, and made-up sample data (vehicle "BMW M4", fake VIN, 14 simulated sensors with `Math.random()`).

## Scope reconciliation (decisions already made with the user, 2026-07-11)
- **Routing**: the existing hash-router SPA is kept. This SPEC does not create new HTML files; it extends `#home` inside `index.html`. The design's "Ajustes" (Settings) and "Telemetría avanzada" (Advanced telemetry) screens are implemented as new hash sections (`#ajustes`, `#telemetry-advanced`) in later SPECs (0020, 0021), NOT as loose `ajustes.html`/`telemetria-avanzada.html`.
- **Vehicle data**: the design uses "BMW M4 (2024)" as a design-tool placeholder, not real domain data. It is replaced with the real `VEHICLE_INFO` (`packages/backend/public/js/vehicle_info.js`: Seat Ibiza 6F, MQB A0). VIN and license plate do not exist in the current domain — they are shown as `—` (already the pattern the design itself uses for "Matrícula" (License plate)).
- **Brand**: "REVLINK" is the design tool's placeholder product name, not a brand decision by the user for this project. The brand text is replaced with "DeepDeepCar" (the current `<h1 class="app-title">` says "Coche", outdated after the 2026-07-10 rename — this SPEC fixes it in passing). The brand SVG icon (abstract geometry) is kept as is, it is generic.
- **Hero health cards (battery / coolant)**: there is NO real DID that measures battery voltage or engine coolant temperature today (the real catalog of 3 sensors is HVAC/compressor, see SPEC 0004). They are shown in a permanent **"Sin datos"** (No data) state (reusing the `degradedVm`/`nodata` pattern already used in `dashboard.js`, SPEC 0014), NEVER with made-up data. When a real DID exists for either one (via SPEC 0017 discovery), this SPEC needs no changes — the component already knows how to paint `ok`/`warn`/`danger`/`nodata`.
- **Alerts panel / clear DTC**: there is no DTC reading or clearing in the backend (Mode 03/04 UDS not implemented). The panel is shown in its permanent **empty state** ("Sin códigos activos. Todo en rango." (No active codes. Everything in range.)), and the "Borrar códigos DTC" (Clear DTC codes) button is left **disabled** with a `title` explaining that it requires a future backend SPEC not yet written. No fake codes are simulated.
- **Quick action "Dispositivo conectado/Reconectar"**: NOT reimplemented with a simulated `setTimeout` as in the design — it is bound to `connectDeviceTransport()` (`api_client.js`, already implemented in SPEC 0011) over the favorite/active device.
- **Quick action "Emparejar nuevo OBD"** (Pair new OBD): reuses the already-existing real flow of `#devices` (`listDevices()`/`createDevice()`), NOT the design's list of fake Bluetooth devices (`ELM327-A32F`, etc.). If no real BLE scanning flow is available yet (FR1 of SPEC 0011 is still pending hardware), the modal reuses the manual-registration form already built in `#devices`.

## Functional Requirements
- [x] FR1: Migrate the design's color/typography/radius/shadow tokens (`css/app.css` of the export: variables `--bg`, `--surface`, `--fg`, `--accent`, `--success`, `--warn`, `--danger`, fonts `Orbitron`/`JetBrains Mono` via Google Fonts, `--radius`) into `packages/backend/public/css/app.css`, replacing the current hex palette. They apply globally (also affects the already-existing `#devices`/`#dashboard` — a visual regression AC, not just the Home).
- [x] FR2: Topnav restyle: "DeepDeepCar" brand + "TELEMETRÍA OBD" subtitle, `conn-pill` bound to the real state of `#connection-status` (maps the existing `status--connected`/`status--disconnected` to the design's 3 visual states `connected`/`connecting`/`disconnected`), profile menu with real links: Home (`#home`), Telemetría avanzada (`#telemetry-advanced`, placeholder until SPEC 0020 exists — link visible but may remain without a destination until then, document it), Ajustes (`#ajustes`, idem until SPEC 0021), "Cerrar sesión" (Log out) disabled (there is no backend auth in this project).
- [x] FR3: Vehicle hero: uses the real `VEHICLE_INFO`; link-state badge (`Enlace activo` / `Sincronizando…` / `Sin enlace`) bound to the real connection state (not to a simulated timer).
- [x] FR4: Health cards (battery, coolant) in permanent `nodata` state with the design's visual pattern (empty bar, "Sin datos" label), documented as blocked by the absence of a real DID.
- [x] FR5: Quick actions (3 buttons): connect/reconnect real device, pair (reuses `#devices` flow), clear DTC (disabled + explanatory tooltip).
- [x] FR6: Decorative `scanlines` effect (pure CSS overlay) ported with no measurable performance impact (no JS, no re-render).
- [x] FR7: Alerts panel in permanent empty state (no fake data).

## Non-Functional Requirements
- Do not break any existing test of `#devices`/`#dashboard`/`#home` (SPEC 0005, 0006, 0007, 0008, 0012-0015).
- Same architectural pattern already established: pure render testable with jsdom + separated IO wiring (SPEC 0014).
- Responsive: no horizontal scroll across the `DESIGN-MANIFEST.json` viewport matrix (360×800 up to 1920×1080).
- No `any`/strict JSDoc types, functions ≤20 lines, JSDoc in every new module.

## Acceptance Criteria
- [x] AC1: The design's color tokens are applied globally; a visual capture at 1440×900 and 390×844 shows no colors from the old palette (`#0e1116`, `#2ecc71`) on any element.
- [x] AC2: The topnav shows "DeepDeepCar" (not "Coche" nor "REVLINK") and the `conn-pill` changes visual state when `#connection-status` changes (jsdom test with the mocked DOM).
- [x] AC3: The hero shows "Seat Ibiza 6F" and "MQB A0" (not "BMW M4"), VIN/license plate as `—`.
- [x] AC4: The battery/coolant health cards show the visual `nodata` state, without any made-up numeric value — verifiable with a unit test on the pure render function.
- [x] AC5: The "Borrar códigos DTC" button is `disabled` with an explanatory `title` (jsdom test).
- [x] AC6: Pressing "Dispositivo conectado/Reconectar" invokes `connectDeviceTransport()` with the id of the active device (unit test with `api_client.js` mocked) — there is no `setTimeout` simulating the connection.
- [ ] AC7: (manual) No horizontal scroll in the 9 viewports of `DESIGN-MANIFEST.json`. **Manual user verification in a real browser — pending.**
- [x] AC8: No existing test (`#devices`, `#dashboard`, 3D viewer) breaks after the global palette change.

## Architectural Constraints
- Pure front (`public/js/`): ZERO domain logic, ZERO new API calls that do not already exist in `api_client.js`.
- Reuse `VEHICLE_INFO`, `connectDeviceTransport`, the `degradedVm`/`nodata` state pattern from SPEC 0014, and the device registration flow of `#devices` — do NOT duplicate logic.
- SRP: separate tokens/CSS module, topnav module (`js/views/topnav.js` or an extension of `home.js`), hero module, quick-actions module.

## Affected Files (planned)
- `packages/backend/public/css/app.css` (MODIFIED — tokens)
- `packages/backend/public/index.html` (MODIFIED — `<title>`, `<h1>`, topnav, `#home` section, Google Fonts link)
- `packages/backend/public/js/views/home.js` (MODIFIED/created if it does not exist — hero, health cards, quick actions)
- `packages/backend/public/js/views/topnav.js` (NEW — profile dropdown, conn-pill)
- `packages/backend/tests/unit/web_home_render.test.ts` (NEW/extended)
- `packages/backend/tests/unit/web_topnav_render.test.ts` (NEW)

## Dependencies / order
- Depends on: SPEC 0011 (`connectDeviceTransport`), SPEC 0012 (shell/jest jsdom), SPEC 0014 (`nodata` pattern), SPEC 0015 (`vehicle_info.js`).
- Blocks: SPEC 0019, 0020, 0021 (all inherit the tokens and topnav of this SPEC).

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~60-90 min nominal (~12-18 min actual according to the project's historical calibration, CLAUDE.md §4.1).

## prompt-score calibration notes (self-assessment)
- Clarity 8 · Specificity 8 (clear contracts: which component reuses which existing function) · Context 9 (explicit reconciliation of each design-vs-domain clash) · Actionability 8 · Scope 8 (bounded M, subsequent screens deferred). **Score ≈ 8.2/10 → PASSES.**
