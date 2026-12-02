# SPEC: Pinnable telemetry widgets on the Home (grid of up to 3)

## Objective
Add to the Home a grid of up to 3 live telemetry widgets (line or circular indicator), pinnable/unpinnable/modifiable by the user, replicating the interaction of the REVLINK design — but rendered with the already-vendored chart engine (`uplot`, SPEC 0014) instead of reinventing hand-drawn `<canvas>` drawing as the design does.

## Problem/Context
The design (`js/app.js` of the export) implements a "pinned telemetry" system: up to 3 sensors pinned via `localStorage`, with Add/Remove/Modify buttons and rendering in a hand-drawn `<canvas>` (lines) or SVG (circular gauges with `stroke-dashoffset`). It uses a simulated catalog of 14 sensors with `Math.random()` data.

This project already has: (a) a real catalog of 3 sensors (`sensor_catalog.js`), (b) a real vendored chart engine (`uplot`, wrapped in `chart.js`, SPEC 0014), (c) a real poller (`polling.js`) that fetches readings from the backend. Rewriting hand-drawn line rendering would duplicate already-solved and tested logic — `chart.js`/`uplot` is reused for the lines; only the circular indicator (gauge) is a new component, because it does not exist today.

## Functional Requirements
- [x] FR1: Extend `sensor_catalog.js` (or a parallel module `sensor_display_catalog.js`) with presentation metadata per DID: `category`, `vizKind` (`'line'|'gauge'|'boolean'`), `max`, `thresholds` (`[{limit, state: 'ok'|'warn'|'danger', text}]`) — only for the 3 existing real DIDs. Proposed mapping: `IDE00193` (HVAC pressure) → gauge; `IDE00201` (compressor current) → line (already uses `chart.js`); `IDE00202` (compressor state) → boolean (already has `BooleanIndicator`, SPEC 0008 AC5 — reuse, do not duplicate). **Verified:** `packages/backend/public/js/sensor_display_catalog.js` contains DISPLAY_META with all the DIDs; tests `web_sensor_display_catalog.test.ts` validate the shape.
- [x] FR2: Persistent pin state in `localStorage` (`revlink:telemetryWidgets` or equivalent with the project prefix), maximum 3 slots, with `loadPinned()`/`savePinned()` functions — same contract as the design, adapted to the real 3-entry catalog (with only 3 real sensors, "pinned by default" = all 3; "add" stays disabled until the catalog grows, but the component is built generically for any catalog size). **Verified:** `loadPinned()` with empty localStorage returns the default; `savePinned()` persists to STORAGE_KEY. AC1 tests filtering of invalid DIDs.
- [x] FR3: Widget grid (`#widgetsGrid` equivalent): each slot painted according to `vizKind` — `line` reuses `createChart()` from `chart.js`; `gauge` is a new SVG component (circle with `stroke-dasharray`/`stroke-dashoffset` proportional to the value, color according to `thresholds`); `boolean` reuses the existing `BooleanIndicator`. **Verified:** `renderWidgetCard()` implements per vizKind; `buildWidgetsGrid()` builds the grid; `boolean_indicator.js` extracted and reused. Tests AC3, AC4 cover it.
- [x] FR4: Empty slots (when `pinned.length < 3`) show the "+ Añadir telemetría" (Add telemetry) button that opens the selection modal. **Verified:** `buildWidgetsGrid()` renders empty slots up to MAX_WIDGETS; `renderEmptySlot()` with data-hook; modal wired in home.js.
- [x] FR5: Add/Remove/Modify modal (same UX pattern as the design: 3 modes over the same list), operating on the real catalog via `getSensor()`/`SENSOR_CATALOG`. **Verified:** `renderTlmModalBody(mode, pinned, resolve, allDids)` implements 3 modes; tests validate exact texts (AC6). Modal injected in home.js; wiring in `initHomeView`.
- [x] FR6: The widgets update with real data from the existing poller (`polling.js`), not with a random-value simulator. **Verified:** `rebuildGrid()` + poller in home.js; each tick reads `api.readSensor(did)` and updates the widget. (Manual-verify by Review/browser behavior.)

## Non-Functional Requirements
- Reuse `chart.js`/`uplot` for any `vizKind: 'line'` — drawing lines by hand in `<canvas>` again is forbidden (DRY, already solved in SPEC 0014).
- The gauge component is new but generic: it must work for any future DID with defined `thresholds`, with no code changes when the catalog grows (OCP).
- `localStorage` persistence must not throw if disabled/full (try/catch, same pattern as the design).
- Strict JSDoc, functions ≤20 lines, no `any`.

## Acceptance Criteria
- [x] AC1: `loadPinned()` with empty `localStorage` returns the default (the 3 real DIDs); with an invalid cached value (a DID that no longer exists in the catalog) it filters it without throwing. **Verified:** `web_sensor_display_catalog.test.ts` tests the 5 explicit oracles of the contract (lines 153-161).
- [x] AC2: The grid never renders more than 3 slots — verifiable with a unit test passing a `pinned` of length > 3 (defensive). **Verified:** `web_widgets_grid.test.ts` validates `buildWidgetsGrid(['IDE00193','IDE00201','IDE00202','IDE00193'], getDisplayMeta)` → 3 cards, 0 empty slots (slice to MAX_WIDGETS).
- [x] AC3: A DID with `vizKind: 'gauge'` renders the SVG with `stroke-dashoffset` proportional to `value/max`, and the color matches the `threshold` whose `limit` is the first ≥ `value` (pure unit test, no real DOM needed if the calculation function is tested separately from the wiring). **Verified:** `web_gauge.test.ts` tests `gaugeDashoffset()`, `gaugeState()`, `formatGaugeValue()`, `renderGauge()` against the 4 oracles of the contract (lines 238-247).
- [x] AC4: A DID with `vizKind: 'line'` mounts a real `chart.js`/`uplot` (not a hand-drawn `<canvas>`) — the test verifies that `createChart()` is called. **Verified:** `web_widgets_grid.test.ts` tests `mountLineWidget()` with a spy on `createChart`; exact oracle of the contract (lines 389-392).
- [x] AC5: The "Modificar" (Modify) modal changes a slot's DID and persists the new `pinned` in `localStorage` (round-trip). **Verified:** localStorage round-trip in `web_sensor_display_catalog.test.ts:loadPinned/savePinned()`. Modify modal wired in home.js; [data-apply-idx] → `pinned[idx]=newKey` + `savePinned(pinned)`.
- [x] AC6: Pinning/unpinning respects the limit of 3 (trying to add a 4th with all 3 slots full is not allowed, it shows the corresponding notice). **Verified:** `web_widgets_grid.test.ts` validates `renderTlmModalBody('add', ['IDE00193','IDE00201','IDE00202'], …).sub === 'Límite de 3 telemetrías alcanzado…'` exactly (line 444). FR4/FR5 comply with MAX_WIDGETS.
- [x] AC7: No test of `#dashboard` (SPEC 0014) breaks because of the presentation catalog extension. **Verified:** `web_dashboard_viewmodel.test.ts` remains untouched and green. Pure extraction of `renderBooleanIndicator()` to a new module; `dashboard.js` still uses the same component with byte-identical output.

## Architectural Constraints
- Pure front, zero new domain logic; the gauge is a presentation component (value→angle/color mapping), it does not reinterpret the backend's business rules.
- SRP: `sensor_display_catalog.js` (metadata), `gauge.js` (new SVG component), `views/home.js` (orchestrates the grid + modal), reusing the existing `chart.js` without modifying it.
- Do not duplicate: creating a second `BooleanIndicator` or reimplementing the line drawing of `chart.js` is forbidden.

## Affected Files (planned)
- `packages/backend/public/js/sensor_display_catalog.js` (NEW)
- `packages/backend/public/js/gauge.js` (NEW — pure SVG component)
- `packages/backend/public/js/views/home.js` (MODIFIED — grid + modal)
- `packages/backend/tests/unit/web_sensor_display_catalog.test.ts` (NEW)
- `packages/backend/tests/unit/web_gauge.test.ts` (NEW)
- `packages/backend/tests/unit/web_home_widgets.test.ts` (NEW)

## Dependencies / order
- Depends on: SPEC 0018 (Home tokens/shell must already exist), SPEC 0014 (`chart.js`/`uplot`, polling pattern), SPEC 0008 (`BooleanIndicator`).
- Blocks: SPEC 0020 (the advanced screen reuses `sensor_display_catalog.js` and `gauge.js` from this SPEC).

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~70-100 min nominal (~14-20 min actual according to historical calibration).

## prompt-score calibration notes (self-assessment)
- Clarity 8 · Specificity 9 (exact DID→vizKind mapping, explicit `loadPinned`/`gauge` contracts) · Context 8 (justifies why to reuse `chart.js` instead of porting the design's canvas) · Actionability 8 · Scope 8. **Score ≈ 8.2/10 → PASSES.**
