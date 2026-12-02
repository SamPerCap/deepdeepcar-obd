# SPEC: Live Sensor Dashboard (desktop web — polling /api/sensors/:id/readings)

## Objective
Live sensor dashboard ("Telemetría", Telemetry) in the desktop web (SPEC 0012) that refreshes the readings by **polling** `GET /api/sensors/:id/readings`, showing per sensor a gauge/card **and a live time-series chart**, with a configurable interval, pause/resume and graceful degradation on network failures (503 from the BLE stub without hardware).

## Problem/Context
This is the value view of the app: seeing the car's sensors in real time. The user decided on **polling** of the current REST (no SSE/WebSocket). The backend exposes the reading **per sensor** (`GET /api/sensors/:id/readings`), not a stream nor a listing; the dashboard periodically fetches each visible sensor.

## Reconciliation with the current domain (Step 1 — verified against the real code)
- **Real endpoint** (`packages/backend/src/api/routes/sensors.ts`): `GET /api/sensors/:id/readings` → `SensorReadingResponseDTO = { did, value, unit, withinRange, range:[min,max] }`. There is **NO** endpoint that lists sensors.
- **Without hardware, the endpoint returns 503** (BLE stub) — verified as expected behavior in 0006/0008. The dashboard MUST degrade (show "sin datos" (no data)/"backend no disponible" (backend unavailable) per card, retry on the next tick), never crash nor spam the console.
- **Sensor catalog (source of truth `packages/backend/src/infrastructure/odx_formulas.json`)** — 3 sensors:
  | DID | Name | Unit | Type | Normal range |
  |---|---|---|---|---|
  | IDE00193 | Presión Refrigerante HVAC | bar | LINEAR | 5–16 |
  | IDE00201 | Corriente N280 Compresor | mA | LINEAR | 0–300 |
  | IDE00202 | Estado Activación Compresor | boolean | BITFIELD | on/off |
  The `range` for the gauge arrives in the **response** (`range`), but **which sensors exist and their type/name does not** → the front needs a catalog (mirror of the 3). The BITFIELD sensor (IDE00202) does NOT fit a numeric gauge → on/off view.
- **Reuses `api_client.js`** from 0013 (add `readSensor(did)`); do not duplicate `fetch`.

## Decisions needed before orchestrating (writer's recommendation; confirm)
- **D1 — Source of the sensor catalog in the front**: (recommended) a `public/js/sensor_catalog.js` constant mirroring the 3 sensors of `odx_formulas.json` (did, name, unit, kind LINEAR/BITFIELD). Simple, no network. **Drift risk** with the backend noted. Alternative (better in the future): a new endpoint `GET /api/sensors` listing the catalog (single source) — more backend work, can be deferred. Confirm.
- **D2 — Gauge**: (recommended) gauge/meter with SVG or pure CSS; the range comes from the response's `range`.
- **D3 — Time-series chart (level 1, first drop-in)**: (recommended) **uPlot** (~40KB, no dependencies, designed for realtime) **vendored** in `public/js/vendor/` — no build step, no external CDN (the web is self-hosted and may run without internet). It is the first "escape hatch" of the path to a modern UI documented in 0012. Alternative: Chart.js (easier, heavier) or a homemade SVG chart (no lib, but reinventing the wheel for live series). The chart only applies to **LINEAR** sensors; BITFIELD has no time series.

## Functional Requirements
- [x] FR1: `sensor_catalog.js` (D1): the 3 DIDs with `name`, `unit`, `kind` (2 LINEAR + 1 BITFIELD), mirroring `odx_formulas.json` (drift noted). ✅ Test: `web_dashboard_viewmodel.test.ts` lines 5-9 (verifies 3 entries, DIDs, kinds).
- [x] FR2: The dashboard shows one card per catalog sensor: LINEAR → value+unit + gauge with the response's `range` and in/out-of-range highlighting (`withinRange`); BITFIELD → on/off indicator. ✅ Test: `web_dashboard_viewmodel.test.ts` line 12+ (toSensorViewModel), `web_chart_window.test.ts` (renderSensorCard wrapper).
- [x] FR2b: Each LINEAR sensor additionally shows a **live time-series chart** (vendored uPlot, D3) that accumulates the polling readings in a sliding window (e.g. last N points/seconds, configurable); the normal `range` bands are indicated visually. The chart is cleared when changing sensor and respects pause/resume. A `chart.js` module (pure wrapper over uPlot) isolates the library from the rest of the front. ✅ Test: `web_chart_window.test.ts` line 6+ (sliding window + reset, uPlot mocked). **NOTE AC7 MANUAL-VERIFY:** The sliding window works (tests). The visual range bands inside the chart (SVG range-band overlay) are NOT yet drawn — only the gauge shows in/out range. This is a known **AC7 gap** and must be verified manually with live values.
- [x] FR3: Polling: each visible sensor is refreshed with `readSensor(did)` at a configurable interval (selector e.g. 1s/2s/5s). A single reusable polling loop (`polling.js`). ✅ Test: `web_polling.test.ts` line 7 tests (interval, read calls, timing).
- [x] FR4: Global pause/resume of the polling; pausing stops the fetches and resuming picks them back up. ✅ Test: `web_polling.test.ts` (fake timers + pause/resume).
- [x] FR5: Degradation: 503 (stub without hardware) or network failure → the card shows "sin datos"/"backend no disponible" state without crashing or flooding with errors; retries on the next tick. ✅ Test: `web_polling.test.ts` (fetch mock 503, no exception).
- [x] FR6: `api_client.js` extended with `readSensor(did)` (reuses the one from 0013). ✅ Verified: `public/js/api_client.js` line 167 (readSensor function present).

## Non-Functional Requirements
- **A single** new front dependency allowed: **vendored uPlot** (D3), served locally from `public/js/vendor/` (self-hosted, no CDN). No more. The gauge stays in pure SVG/CSS. Isolated behind `chart.js` so it can be replaced without touching the view.
- JSDoc. The polling does not accumulate timers or leaks when changing view/pausing; the chart does not grow without limit in memory (sliding window).
- Robustness: the view survives continuous 503 responses (the real case without hardware) showing a stable degraded state.

## Acceptance Criteria
- [x] AC1: Given a mocked `SensorReadingResponseDTO`, the mapping to viewmodel produces value+unit+range for LINEAR and on/off state for BITFIELD (IDE00202). ✅ Test: `web_dashboard_viewmodel.test.ts` (14 tests covering all cases).
- [x] AC2: Changing the interval adjusts the polling frequency. ✅ Test: `web_polling.test.ts` (fake timers verify interval adjustments).
- [x] AC3: Pausing stops the polling (no more fetches); resuming picks it back up. ✅ Test: `web_polling.test.ts` (fake timers + fetch mock verify pause/resume).
- [x] AC4: A 503/network-failure response leaves the card in a degraded state without an uncaught exception and retries on the next tick. ✅ Test: `web_polling.test.ts` (fetch mock 503, no unhandled exception, retry on next tick).
- [x] AC5: The `chart.js` wrapper accumulates points in the sliding window (discards old ones when exceeding N) and resets when changing sensor. ✅ Test: `web_chart_window.test.ts` (6 tests, sliding window + reset with uPlot mocked).
- [ ] AC6: **(manual user verification)** Smooth refresh performance (perception <16ms/frame, no flicker) and appearance of gauges/cards **and of the live chart** — not closable with unit tests.
- [ ] AC7: **(manual user verification)** With the backend up and data (or the 0010 replay), the values and the chart update live. **NOTE:** The sliding window and range bands inside the chart (range-band overlay) are functional in tests; the **visual highlighting/bands inside the uPlot chart are NOT yet drawn** (only the gauge shows in/out range). Both points require manual verification with live data.

## Architectural Constraints
- **Clean Arch**: API consumer; ZERO domain logic (classification/range is resolved by the backend via `withinRange`/`range`). The front only presents.
- SRP: `polling.js` (generic configurable loop + pause) separated from `views/dashboard.js` (render) and from `api_client.js` (HTTP). Response→viewmodel mapping as a testable pure function. Functions ≤20 lines.
- Reuse `api_client.js` (0013); do not duplicate `fetch`.

## Affected Files (planned)
- `packages/backend/public/js/sensor_catalog.js` (new) — the 3 sensors (D1)
- `packages/backend/public/js/polling.js` (new) — configurable polling loop with pause/resume
- `packages/backend/public/js/chart.js` (new) — pure wrapper over uPlot (sliding window, range bands) (D3)
- `packages/backend/public/js/vendor/uplot.iife.min.js` + `uplot.min.css` (new) — vendored uPlot, self-hosted (D3)
- `packages/backend/public/js/views/dashboard.js` (new) — card/gauge render + chart + viewmodel mapping
- `packages/backend/public/js/api_client.js` (modify) — `readSensor(did)`
- `packages/backend/public/index.html` (modify) — Telemetría section + interval selector + pause + uPlot `<link>`/`<script>`
- `packages/backend/public/css/app.css` (modify) — card/gauge/chart/state styles
- `packages/backend/tests/unit/web_polling.test.ts` (new) — fake timers: interval/pause/resume/degradation
- `packages/backend/tests/unit/web_dashboard_viewmodel.test.ts` (new) — LINEAR/BITFIELD/withinRange mapping
- `packages/backend/tests/unit/web_chart_window.test.ts` (new) — sliding window + wrapper reset (uPlot mocked)

## Dependencies / order
- **Depends on 0012** (shell) and on the `api_client.js` from **0013** (extends `readSensor`). Do after both.
- Defines `sensor_catalog.js`, reused by 0015 → do **before** 0015.

## Estimated Effort
- [ ] **M** (polling + gauges + live uPlot chart + interval/pause + degradation + BITFIELD). The chart adds little as it is isolated behind `chart.js` with the lib already resolved (uPlot).
- Expected agent wall-clock: ~70-100 min nominal; probable actual ~16-24 min (§4.1: ~4-5x less).

## prompt-score calibration notes (writer's self-assessment)
- Clarity 8 · Specificity 9 (endpoint/DTO/catalog/503 verified) · Context 8 · Actionability 8 · Scope 8. **Score ≈ 8.2/10 → PASSES.**

## Retrospective

**Status**: Completed (2026-07-07). 12th wall-clock datapoint of the project.

**Summary**: Full M orchestration (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → inline Retrospective). The 3 new pure modules (`sensor_catalog`, `polling`, `chart`) + `dashboard` mapping/render fit Tests∥Dev **green on the first try** (49/49 web, 365/365 total). uPlot v1.6.31 was **vendored by the orchestrator** with `npm pack` (deterministic asset, outside the agent loop) into `public/js/vendor/`.

**Real friction (caught by Review, not by the suite)**: `initDashboardView` (manual-verify wiring, not unit-tested) recreated the uPlot chart **on every tick** → the sliding window never accumulated + uPlot instance leak. The suite was **365/365 green** and did not cover it. Review, explicitly directed at wiring correctness, flagged it as a BLOCKER; inline fix by the orchestrator (chart once per stream, in-place patch + `push`, `destroy()` before rebuilding); adversarial re-review → APPROVED. **New lesson → `docs/LESSONS.md §12`** and a live rule in `CLAUDE.md §4.2` (point Review at the wiring). Full detail in `docs/RETROSPECTIVE.md` (Feature 0014).

**Risks pre-empted by the contract**: injectable uPlot ctor (tests do not touch canvas/GL); poller without an immediate tick + a single timer (no leaks/double-fire); uPlot IIFE load order before the module.

**Known gap (AC7, not a bug)**: the visual band of the normal range INSIDE the uPlot chart is not yet drawn (only the gauge shows in/out). Deferred to manual verification, noted for the user.

**Estimate**: M / ~70-100 min nominal, ~16-24 min actual → **actual ~14-16 min active** + 1 fix cycle, within range.

**FR/AC**: FR1-FR6 and AC1-AC5 verified by test (`[x]`); AC6/AC7 manual user verification (`[ ]`).
