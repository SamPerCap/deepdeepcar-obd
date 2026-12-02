# SPEC: Advanced Telemetry screen (full list + enlarged chart)

## Objective
Add the `#telemetry-advanced` section (a new hash route of the SPA) that lists every sensor in the catalog with a category filter, a pin/unpin button for the Home, and an enlarged-chart modal, replicating `telemetria-avanzada.html` from the REVLINK design inside the existing SPA architecture.

## Problem/Context
The design exports `telemetria-avanzada.html` as a standalone screen with: category filter chips, a list of sensor rows (visualization + value + pin button), and a large chart modal with axes. Per the reconciliation decision of SPEC 0018, this is implemented as a new hash section (`#telemetry-advanced`) inside `index.html`, not as a loose HTML file.

## Functional Requirements
- [x] FR1: Register `telemetry-advanced` in the router's `SECTIONS` array (`js/app.js`) and add the matching link in the topnav (already prepared as a placeholder in SPEC 0018 FR2).
- [x] FR2: Category filter chips, generated dynamically from the categories present in `sensor_display_catalog.js` (SPEC 0019): "Todos" (All) + one per real category. With the current catalog of 3 DIDs this may collapse to 1-2 categories; the component must not assume a fixed number.
- [x] FR3: List of sensor rows: each row shows category, name, visualization (`chart.js`/`uplot` for `line`, `gauge.js` for `gauge`, `BooleanIndicator` for `boolean`, all reused from SPEC 0019, zero duplication), current value+unit, and a button "Anclar a inicio" (Pin to home) / "Anclado ✓" (Pinned) / "Límite alcanzado" (Limit reached) depending on the state of `loadPinned()`.
- [x] FR4: The pin/unpin button in this view updates the same state (`localStorage`) as the Home grid; they must stay in sync without reloading the page if the user navigates between `#home` and `#telemetry-advanced` in the same session.
- [x] FR5: An "Ampliar" (Enlarge) button on `line` rows opens a modal with a large chart; it reuses `chart.js`/`uplot` at a larger size (same component, wider/taller) and does NOT reimplement the X/Y axis drawing by hand as the design does.
- [x] FR6: Apply the visual tokens already migrated in SPEC 0018 (no additional token work in this SPEC).

## Non-Functional Requirements
- Reuses 100% of the visualization components from SPEC 0019; this SPEC is orchestration/listing, not a new chart engine.
- Responsive: no horizontal scroll across the viewport matrix of `DESIGN-MANIFEST.json`.
- Lazy: the view is only mounted/painted when `#telemetry-advanced` is active (same dispose-on-exit pattern as the 3D viewer, SPEC 0016, to avoid accumulating listeners/intervals if the catalog grows).

## Acceptance Criteria
- [x] AC1: Navigating to `#telemetry-advanced` renders one row per catalog entry, grouped/filterable by category (jsdom test on the pure render function).
- [x] AC2: The "Todos" filter shows all rows; selecting a category hides the non-matching ones (unit test on the pure `applyFilter` function, no real browser DOM needed).
- [x] AC3: Pinning a sensor from this view and going back to `#home` shows the pinned widget in the grid (integration test of shared state via `localStorage`).
- [x] AC4: With all 3 slots full, the pin button of an unpinned sensor shows "Límite alcanzado" and is disabled.
- [x] AC5: Opening "Ampliar" on a `line` sensor mounts a `chart.js`/`uplot` instance (no manual drawing on `<canvas>`) and `dispose()` cleans it up when the modal closes, with no resource leaks across repeated openings (same verification pattern as SPEC 0016 AC3).
- [x] AC6: Leaving `#telemetry-advanced` for another section cleans up the view's listeners/intervals (no accumulation on repeated visits).

## Architectural Constraints
- Zero new domain logic; pure presentation orchestration over existing catalogs and components.
- SRP: new `views/telemetry_advanced.js`, separate from `views/home.js`; they share `sensor_display_catalog.js`/`gauge.js`/`chart.js` by import, not by copy.
- OCP: adding a new category or sensor to the catalog must not require touching this view's filter/render code.

## Affected Files (planned)
- `packages/backend/public/js/app.js` (MODIFIED: new section in `SECTIONS`, mount/dispose)
- `packages/backend/public/index.html` (MODIFIED: new `<section id="telemetry-advanced">`)
- `packages/backend/public/js/views/telemetry_advanced.js` (NEW)
- `packages/backend/tests/unit/web_telemetry_advanced_render.test.ts` (NEW)
- `packages/backend/tests/unit/web_telemetry_advanced_lifecycle.test.ts` (NEW)

## Dependencies / order
- Depends on: SPEC 0018 (tokens/topnav/prepared link), SPEC 0019 (`sensor_display_catalog.js`, `gauge.js`, shared pinning state).
- Blocks nothing; it is the last purely visual screen in the chain.

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~60-90 min nominal (~12-18 min real per historical calibration).

## prompt-score calibration notes (self-assessment)
- Clarity 8 · Specificity 8 · Context 8 (states explicitly what is reused vs. what is new) · Actionability 8 · Scope 8 (bounded M, depends cleanly on 0018/0019). **Score ≈ 8.0/10 → PASSES.**
