# SPEC: Home / Vehicle Info + Sensor Menu (desktop web)

> **Extended 2026-07-07** (user request after verifying the 0012 shell): adds (a) the wiring of the **`#vehicle-name` model chip** that the 0012 shell already renders in the header with a `<Modelo>` placeholder, and (b) the definition of the **3D mount slot** (`#vehicle-3d-slot`) as a contract that the new SPEC **0016** (three.js 3D viewer) will consume. Changes marked **[EXTENSION 0015]**.

## Objective
**Welcome** landing page and navigation hub of the desktop web (SPEC 0012): welcome + vehicle information card (Seat Ibiza 6F, MQB A0 platform) + current connection state + **links to the web's sections** (Dispositivos, Telemetría) + a sensor menu that, when one is tapped, navigates to the Telemetría view (SPEC 0014) focused on that sensor ("scan information → receive telemetry"). Web mirror of the RN app's `HomeScreen` (SPEC 0008). It is also the view that **provides the single source of vehicle data** (`vehicle_info.js`) and the **mount slot** where SPEC 0016 draws the 3D model.

## Problem/Context
The shell (0012) opens on an empty Home view. As on mobile (0008), the user wants a "complete" home: welcome, vehicle info and the ability to **choose which sensor to scan**, not land directly on a dashboard. It is the view that gives coherence to the navigation between 0012/0013/0014.

## Reconciliation with the current domain (Step 1 — verified against the real code)
- **There is NO vehicle endpoint**: the real routes are `/health`, `/api/devices*`, `/api/sensors/:id/readings`. The vehicle info (make/model/platform) is **static** today — there is no configurable `Vehicle` entity nor an endpoint serving it. On mobile (0008 FR1) it was resolved with static data on the screen itself.
- **Connection state**: derivable from `GET /api/devices` (is there any `DeviceDTO` with `status:'connected'`?) or from the 0012 `/health` ping. Reuse, do not invent an endpoint.
- **Sensor catalog**: reuse `public/js/sensor_catalog.js` from **0014** (the 3 sensors). Do not duplicate.
- **No 3D here; slot defined for 0016**: the real 3D model on the web is SPEC **0016** (equivalent to how 0008 left a placeholder and 0009 did the 3D on mobile). This SPEC defines the **mount container** `<div id="vehicle-3d-slot">` with a **visual placeholder** (car image/illustration + label "Modelo 3D — próximamente" (3D model — coming soon)) as **reserve/fallback content**. 0016 mounts its canvas inside that slot and hides the fallback when WebGL is available; if 0016 is not present or WebGL fails, the placeholder stays visible. The slot is the **only coupling point** between 0015 and 0016.
- **[EXTENSION 0015] Model chip in the header (0012)**: the 0012 shell already renders `<span id="vehicle-name">&lt;Modelo&gt;</span>` in `index.html` with the literal placeholder `<Modelo>`. This SPEC wires it: `home.js` (or the startup) writes `document.getElementById('vehicle-name').textContent = vehicleInfo.model` from `vehicle_info.js`. It is a text assignment on an already-existing element — **no shell refactor**.

## Decisions needed before orchestrating (writer's recommendation; confirm)
- **D1 — Source of the vehicle info**: (recommended) a static constant in the front (`public/js/vehicle_info.js`) with make/model/platform (Seat Ibiza 6F, MQB A0). Future alternative: a minimal endpoint `GET /api/vehicle` (single source) — **deferred**, noted as a future dependency. Confirm.
- **D2 — Source of the connection state**: (recommended) reuse `GET /api/devices` (≥1 `connected` → "Conectado"). Alternative: the 0012 `/health` ping (only says whether the backend is alive, not whether the dongle is connected). The first is recommended for correct semantics.

## Functional Requirements
- [x] FR1: The Home shows welcome + "Información del vehículo" (Vehicle information) card (make/model Seat Ibiza 6F, platform MQB A0) with static data (D1). *(test: renderVehicleCard, verifies HTML structure + texts)*
- [x] FR2: The Home shows the current connection state derived from `GET /api/devices` (D2): "Conectado" if any device is `connected`, "Desconectado" otherwise. *(tests: isAnyConnected, renderConnectionStatus mock — 6 tests)*
- [ ] FR3: The Home shows **navigation links to the web's sections** (cards/buttons to Dispositivos and Telemetría) that lead to the corresponding section via the shell's navigation (0012). **(manual user verification)**
- [x] FR4: The Home shows a menu/list of the scannable sensors (the 3 from 0014's `sensor_catalog.js`) with name and unit. *(test: renderSensorMenu, 4 tests for structure + data-did + name + unit)*
- [ ] FR5: When a sensor in the menu is tapped, it navigates to the Telemetría view (0014) focused on that DID (using the shell navigation from 0012). **(manual user verification)** — the intent is testable (click + delegated events), but navigation within the shell requires manual verification
- [x] FR6: Central mount slot `<div id="vehicle-3d-slot">` for the vehicle model, with **reserve content** (image/illustration + label "Modelo 3D — próximamente") visible when 0016 has not mounted anything. The slot and its id are the contract for SPEC 0016 (do not rename without updating 0016). *(test: renderVehicle3dSlot, verifies id/class + exact fallback label)*
- [ ] FR7: The Home is the default view when loading the web (integrated with the 0012 navigation). **(manual user verification)** — integration with the shell routing
- [x] FR8: **[EXTENSION 0015]** On loading the Home, the header's `#vehicle-name` chip (0012 shell) is filled with the real model from `vehicle_info.js` (replaces the `<Modelo>` placeholder). If `vehicle_info.js` provides no model, the chip stays hidden (it does not show `<Modelo>` in production). *(tests: wireVehicleName, 5 tests for text + hiding + XSS + null-safety)*

## Non-Functional Requirements
- Zero new dependencies; vanilla JS. JSDoc. Graceful degradation: if `GET /api/devices` fails, the connection state shows "desconocido" (unknown)/"desconectado" without breaking the home.
- Reuse `api_client.js` (0013) and `sensor_catalog.js` (0014); do not duplicate.

## Acceptance Criteria
- [ ] AC1: **(manual user verification)** The Home renders welcome + vehicle info card + connection state + placeholder with its label. *(visual/layout — real browser)*
- [x] AC2: The menu lists exactly the 3 catalog sensors with their name and unit. *(jsdom test on the pure menu render function — 4 tests, 100% coverage)*
- [x] AC2b: **[EXTENSION 0015]** Given a `#vehicle-name` in the DOM and a `vehicle_info.js` with `model`, the startup function writes the model into the chip; with an empty/absent `model`, it hides the chip. *(jsdom test on wireVehicleName — 5 tests, includes XSS guard + null safety, 100% coverage)*
- [x] AC2c: **[EXTENSION 0015]** The Home render includes a `#vehicle-3d-slot` with the reserve content and its label. *(jsdom test on renderVehicle3dSlot — 1 test verifies id/class + exact fallback label)*
- [ ] AC3: **(manual user verification)** Tapping a sensor navigates to the Dashboard focused on that DID (title/value correspond to the chosen sensor). *(click + shell navigation)*
- [x] AC4: The connection state reflects "Conectado" when `GET /api/devices` includes ≥1 `connected`, and "Desconectado" when not; a fetch failure does not break the home. *(test with fetch mock — 6 renderConnectionStatus tests, null-safety, 100% coverage)*
- [ ] AC5: **(manual user verification)** The navigation links (Dispositivos, Telemetría) lead to the corresponding shell section. *(shell navigation, clicks)*
- [ ] AC6: **(manual user verification)** Appearance of the home and visibility of the placeholder. *(visual/layout — real browser)*

## Architectural Constraints
- **Clean Arch**: API consumer; ZERO domain logic. Vehicle info as **data** (constant), not logic.
- SRP: `vehicle_info.js` (data), `views/home.js` (render + navigation), reuses `api_client.js` (0013) and `sensor_catalog.js` (0014). Pure render functions ≤20 lines.
- Do not duplicate the sensor catalog nor the HTTP wrapper; import them from their modules.

## Affected Files (planned)
- `packages/backend/public/js/vehicle_info.js` (new) — static vehicle data (D1); exposes at least `{ make, model, platform }` (single source, consumed by the home, the `#vehicle-name` chip and, in the future, 0016)
- `packages/backend/public/js/views/home.js` (new) — home render + connection state + menu + navigation + **[EXTENSION 0015]** `#vehicle-name` chip wiring + render of the `#vehicle-3d-slot` with its fallback
- `packages/backend/public/index.html` (modify) — Home section (default) with the `#vehicle-3d-slot`
- `packages/backend/public/css/app.css` (modify) — home/card/menu/3D slot styles
- `packages/backend/public/assets/` (new, optional) — placeholder car image/illustration (slot's reserve content)
- `packages/backend/tests/unit/web_home_render.test.ts` (new) — menu (3 sensors) + connection state (fetch mock) + **[EXTENSION 0015]** `#vehicle-name` wiring + presence of the `#vehicle-3d-slot`

## Dependencies / order
- **Depends on 0012** (shell/nav + `#vehicle-name` chip), **0013** (`api_client.js`) and **0014** (`sensor_catalog.js` + Dashboard view as the navigation target). Do **last** in the web-data series.
- **Provides to 0016**: the `#vehicle-3d-slot` (mount contract) and `vehicle_info.js` (vehicle data). 0016 can be orchestrated in parallel/afterwards once this slot exists; if 0016 is done before 0015, 0016 creates a minimal temporary slot (document in 0016).
- Future dependency noted (non-blocking): `GET /api/vehicle` endpoint if dynamic vehicle info is wanted (D1).

## Estimated Effort
- [ ] **M** (presentational home + connection state + menu + navigation + chip/slot wiring; reuses a lot from 0013/0014). It went up from S/M to M due to the extension (`#vehicle-name` chip + 3D slot contract), although both additions are small.
- Expected agent wall-clock: ~45-60 min nominal; probable actual ~10-15 min (§4.1: ~4-5x less).

## prompt-score calibration notes (writer's self-assessment)
- Clarity 8 · Specificity 9 (reused endpoints verified; static vehicle info justified; `#vehicle-name`/`#vehicle-3d-slot` contract explicit) · Context 8 · Actionability 9 · Scope 8. **Score ≈ 8.3/10 → PASSES.**

## Retrospective

**Status**: Completed (2026-07-07) — green on the first try, 0 findings. 13th datapoint. **Closes the web-data series 0012→0013→0014→0015.**

**Summary**: Full M orchestration (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → inline Retrospective). Exact contract persisted; Tests∥Dev fit together on disjoint files **without mismatches** (20/20 home, 385/385 total). Review, explicitly directed at the wiring (LESSONS §12), APPROVED with 0 findings after verifying point by point the `.catch`→null, the guarded `replaceWith`, the guarded click handler and the absence of header clobbering.

**Reuse without duplicating**: it consumes `api_client.js` (0013, `listDevices` for connection state) and `SENSOR_CATALOG` (0014, sensor menu) by importing them — both FROZEN in the contract. A result of the initial decision to orchestrate 0013→0014→0015 in order instead of fabricating stubs.

**Contract for 0016**: `#vehicle-3d-slot` (frozen id/class) + `vehicle_info.js` (single vehicle source) are the only coupling point for SPEC 0016 (three.js 3D viewer). The slot's fallback ("Modelo 3D — próximamente") stays visible until 0016 mounts its canvas.

**Estimate**: M / ~45-60 min nominal, ~10-15 min actual → within range. Detail in `docs/RETROSPECTIVE.md` (Feature 0015).

**FR/AC**: FR1/FR2/FR4/FR6/FR8 and AC2/AC2b/AC2c/AC4 verified by test (`[x]`); FR3/FR5/FR7 and AC1/AC3/AC5/AC6 manual user verification (`[ ]`; FR5 focus = best-effort, unit guarantee only the `data-did`).
