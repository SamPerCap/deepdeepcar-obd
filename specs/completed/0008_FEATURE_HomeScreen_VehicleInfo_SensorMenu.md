# SPEC: Home Screen, Vehicle Info & Sensor Selection Menu

## Objective
Turn the app into a usable shell: a main screen with a welcome + basic vehicle information (Seat Ibiza 6F) and a menu to choose which sensor to scan; when one is chosen, navigate to the real-time dashboard (SPEC 0006) parameterized for that sensor.

## Problem/Context
Today `App.tsx` stacks `HomeScreen` (trivial scaffold: title + status) and `DashboardScreen` (fixed to a single sensor `IDE00193`) on top of each other, with no navigation. After seeing the simulator, the user wants "something more complete": a real home with a welcome/vehicle info and the ability to **choose what to scan** among the supported sensors, not just see the hardcoded AC pressure.

## Reconciliation with the current domain (Step 1 — verified against the real code)
- **Actually supported sensors** (from `packages/backend/src/infrastructure/odx_formulas.json`, source of truth):
  | DID | Name | Unit | Type | Normal range |
  |---|---|---|---|---|
  | IDE00193 | Presión Refrigerante HVAC | bar | LINEAR | 5–16 |
  | IDE00201 | Corriente N280 Compresor | mA | LINEAR | 0–300 |
  | IDE00202 | Estado Activación Compresor | boolean | BITFIELD | on/off |
  The menu must list **these 3** (no invented sensors). When a DID is added to the backend catalog, it should appear here (see decision D2).
- **There is no navigation**: `App.tsx` does not use React Navigation (not installed). Existing comment: "promote to a navigator when a third screen lands".
- **`DashboardScreen` is hardcoded**: `const DID = 'IDE00193'` and `GAUGE_MIN/MAX = 0/25`. To scan other sensors it must be **parameterized** (DID + metadata). The `IDE00202` sensor is boolean → it does NOT fit Gauge/LineChart; it needs an on/off view.
- **Runtime**: the read endpoint gives 503 with the BLE stub → the home and the dashboard must degrade gracefully (show state, not crash).

## Decisions needed before orchestrating (writer's recommendation; confirm)
- **D1 — Navigation**: **DECIDED by the user (2026-07-05): React Navigation** (`@react-navigation/native` + `@react-navigation/native-stack` + `react-native-screens` + `react-native-safe-area-context`, installed via Expo). Standard, scalable navigation. A `RootNavigator` (stack) is created: Home → Dashboard(sensor). `App.tsx` uses `NavigationContainer`. It replaces the current HomeScreen+DashboardScreen stacking.
- **D2 — Source of the sensor list**: (recommended) a **constant in mobile** `lib/sensor_catalog.ts` mirroring the catalog (3 sensors), simple and network-free. Alternative: a new backend endpoint `GET /api/sensors` (real single source, avoids drift, but it is backend work).
- **D3 — Vehicle 3D**: **DEFERRED to SPEC 0009** (not included here). Reason: it requires `expo-gl` + `expo-three`/three.js + a `.glb` model asset that does not exist in the repo → it is M-L on its own and is the biggest point of uncertainty. This SPEC leaves a **placeholder** on the home (car image/illustration or a reserved card) labeled "3D model coming soon", so as not to block the shell. See "3D — note" below.

## Functional Requirements
- [x] FR1: `HomeScreen` shows a welcome and a "Información del vehículo" (Vehicle information) card (make/model Seat Ibiza 6F, platform MQB A0, and the current connection state from `device_store`).
- [x] FR2: `HomeScreen` shows a central visual placeholder for the vehicle model (image/illustration) with the label "Modelo 3D — próximamente" (3D model — coming soon) (the real 3D = SPEC 0009).
- [x] FR3: `HomeScreen` shows a menu/list of scannable sensors (the 3 from the catalog) with name and unit.
- [x] FR4: When a sensor in the menu is tapped, navigate to that sensor's `DashboardScreen` (DID + metadata).
- [x] FR5: `DashboardScreen` is parameterized by sensor: it accepts the DID, name, unit and range; it uses Gauge/LineChart for LINEAR sensors and an on/off view for BITFIELD (IDE00202).
- [x] FR6: "Volver" (Back) button from the dashboard to the home.
- [x] FR7: Graceful degradation if there is no reading (503/stub): clear states, no crash.

## Non-Functional Requirements
- Simplicity and robustness above all (user priority); documentation (JSDoc) on every piece.
- No new native dependencies if the recommended D1/D2 are chosen.
- Do not break the 73 existing mobile tests; the parameterized `DashboardScreen` must keep meeting its 0006 ACs for IDE00193.

## Acceptance Criteria
- [x] AC1: The home renders welcome + vehicle info card + connection state.
- [x] AC2: The menu lists exactly the 3 catalog sensors with their name and unit.
- [x] AC3: Tapping a sensor navigates to that DID's dashboard (the dashboard's title/value corresponds to the chosen sensor).
- [x] AC4: The dashboard of a LINEAR sensor (IDE00201, mA, 0–300) shows Gauge/LineChart with its correct range (not the hardcoded 0–25).
- [x] AC5: The dashboard of the BITFIELD sensor (IDE00202) shows an on/off view (not a numeric gauge).
- [x] AC6: "Volver" returns to the home; the 3D placeholder is visible with its label.
- [x] AC7: With the backend down (503), the home and the dashboard do not crash (degraded state).

## Architectural Constraints
- Clean/SRP: sensor catalog as data (`lib/sensor_catalog.ts`, D2), navigation as simple state (App.tsx, D1), presentational `HomeScreen` + navigate action, `DashboardScreen` receives props (no hardcoding). Presentation components without fetching inside.
- Reuse what exists: `useAutoRefresh`, `sensor_api.getSensorReading`, `classifyReading/pushReading`, `useSensorHistory` (0007 persistence), Gauge/AlertBanner/LineChart. Add only a `BooleanIndicator` component for the BITFIELD.
- Types: use `SensorReadingResponseDTO`; define a `SensorCatalogEntry { did, name, unit, kind: 'LINEAR'|'BITFIELD', min?, max? }`. No `any`, functions ≤20 lines, `@/` imports.

## Affected Files (planned)
- `packages/mobile/src/lib/sensor_catalog.ts` (new) — the 3 sensors + `SensorCatalogEntry` type (D2)
- `packages/mobile/src/screens/HomeScreen.tsx` (modify) — welcome + vehicle info + placeholder + menu
- `packages/mobile/src/components/SensorMenu.tsx` (new) — tappable sensor list
- `packages/mobile/src/components/VehicleInfoCard.tsx` (new) — info card + 3D placeholder
- `packages/mobile/src/components/BooleanIndicator.tsx` (new) — on/off view for BITFIELD
- `packages/mobile/src/screens/DashboardScreen.tsx` (modify) — parameterize by `SensorCatalogEntry` (received via route params) + back button/gesture; branch LINEAR vs BITFIELD; keep the current behavior for IDE00193
- `packages/mobile/src/navigation/RootNavigator.tsx` (new) — stack navigator Home → Dashboard(sensor) with param types (D1, React Navigation)
- `packages/mobile/src/App.tsx` (modify) — `NavigationContainer` + `RootNavigator` (replaces the current stacking)
- `packages/mobile/package.json` — +`@react-navigation/native`, `@react-navigation/native-stack`, `react-native-screens`, `react-native-safe-area-context` (installed by the orchestrator before orchestrating)

## Data Flow
```
App (state: 'home' | {sensor})
  ├─ HomeScreen(onSelect) → VehicleInfoCard + 3D placeholder + SensorMenu(catalog)
  │     └─ onSelect(entry) → App setState({sensor: entry})
  └─ DashboardScreen(sensor, onBack)
        ├─ LINEAR  → Gauge(min,max) + LineChart + AlertBanner  (as in 0006, parameterized)
        └─ BITFIELD→ BooleanIndicator(value)
        polling useAutoRefresh → getSensorReading(sensor.did) → persist (0007)
```

## 3D — note (why it is deferred, D3)
In React Native/Expo, real 3D requires `expo-gl` + `expo-three` (three.js) + a `.glb` asset of the Seat Ibiza (it does not exist in the repo; it would have to be modeled/obtained under license). It is its own M-L effort and the biggest technical/performance risk. This SPEC delivers the shell with a placeholder; the 3D is tackled in **SPEC 0009 (proposal)** with its approach decision: (a) real 3D expo-gl/three + asset, (b) simple render/image rotation, (c) generic model. This way the user sees the app "more complete" right away, without blocking it on the 3D asset.

## Required Tests (light — user priority)
- `sensor_catalog`: contains the 3 expected DIDs with correct metadata.
- `HomeScreen` (smoke): renders welcome + card + menu with 3 items; `onSelect` fires with the correct DID.
- Parameterized `DashboardScreen`: with a LINEAR sensor it uses Gauge (the sensor's range); with BITFIELD it uses BooleanIndicator; IDE00193 regression (0006) stays green.
- `App`: the state switch toggles home↔dashboard (smoke).
- Regression: the 73 existing mobile tests green.

## Estimated Effort
- [X] M (shell + navigation + dashboard parameterization; 3D excluded)
- Expected agent wall-clock: ~60-90 min nominal; probable actual ~15-25 min of active agent time (§4.1: ~3-4x less).

## Retrospective — SPEC 0008

_(First SPEC created via `/spec-writer` in this session. Inline retrospective (agent savings due to the user's consumption concern); same scope.)_

### What went well
- **`/spec-writer` with prior reconciliation** produced a 7.8/10 SPEC grounded against the real code: it caught that the request ("3D model in the middle of the screen") required heavy dependencies + a non-existent asset, and split the 3D off into a future SPEC 0009, already delivering a useful shell (home + menu + navigation + parameterized dashboard).
- **Fix of the classification defect without breaking 0006**: the Architect detected that `classifyReading` hardcodes physical limits `[2,25]` (HVAC) → the current sensor (mA 0-300) would give a permanent 'Error'. Instead of deferring it (the Architect's proposal) or modifying `classifyReading` (which would break 0006 tests), the orchestrator added a new function `classifyByRange(value,min,max)` in `lib/sensor_catalog.ts` and used it in the LINEAR branch. Correct for all sensors, zero regression (0006 dashboard tests green due to banner visibility).
- **Impeccable backward compatibility**: `DashboardScreen` dual-props (`sensor` prop > route param > DEFAULT_SENSOR) → the 6 tests from 0006/0007 stay green without touching them; parameterization + new LINEAR/BITFIELD branches on top.
- React Navigation integrated (stack Home→Dashboard) with the documented jest mock of safe-area-context; 95/95 mobile green.

### What went wrong / debt
- **`classifyReading` is left unused in production** (superseded by `classifyByRange`); it is still exported and tested in `sensor_status.ts`. Minor debt: consolidate into a single classification function (parameterizable by physical/normal limits) in a future SPEC. Not touched now so as not to widen the blast radius.
- **UX NIT**: `LinearView` with `reading===null` (before the first fetch, ~500ms) shows status 'Error' + AlertBanner. Transient; a neutral "loading" state could be shown. Non-blocking.
- **Wall-clock anomaly**: the Dev agent reported ~105 min wall duration vs ~73k tokens (normal usage) — probable stall/idle, not active work. It muddies this feature's datapoint (see §4.1).

### Estimation accuracy (7th datapoint, with a caveat)
- Estimated: M / ~60-90 min (or ~15-25 actual) — Actual: Architect ~3min + Tests ~2min active; Dev with anomalous wall duration (~105 min elapsed, ~73k tokens → probable idle). Discounting the anomaly, the active work fits the pattern ~3-4x below nominal. Record as a "dirty" datapoint.

### Patterns for a reusable skill
- `rn-navigation-catalog-driven-ui` (in SKILLS.md): React Navigation native stack + screen parameterized by route params with a backward-compatible default + data-catalog-driven menu + `classifyByRange` (classification by the sensor's own range).

### Action on CLAUDE.md / templates
- §4.1: 7th datapoint (with the caveat about the Dev wall-clock anomaly).
- Debt noted: unify `classifyReading`/`classifyByRange`; the real 3D = SPEC 0009 (pending choice of the .glb asset — source research already done, Sketchfab CC-BY).
- Note: it was the 1st SPEC via `/spec-writer`; the spec-writer→reconciliation→orchestration flow worked end-to-end.
