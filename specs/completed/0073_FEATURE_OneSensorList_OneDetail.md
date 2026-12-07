# SPEC 0073 — One sensor list, one sensor detail

Status: completed 2026-12-07 (AC7 pending manual user verification) · Estimated effort: M (1 day) · Depends on: 0072 (commit 371a08c) · Analysis: `docs/research/2026-12-07_ui_architecture.md` §4.1 (items 1-3), §5.2 (R4-R6), §7 · Followed by: 0074 (En vivo tab)

Validation: /prompt-score 9/10 (clarity 9, specificity 9, context 9, actionability 9, scope 7), 2026-12-07.

## Objective

The app still has two sensor lists (Datos → «Sensores» = `ExplorerScreen`, Datos → «En vivo» = `TelemetryAdvancedScreen`) and three sensor detail views (`DashboardScreen`, the `ExplorerDetail` modal, the `adv-chart-modal`). This SPEC leaves **one list** (Datos → Sensores) and **one detail screen** (`Dashboard`), and compacts the list header to rule R4 (fixed chrome ≤ 25 % of the viewport: one search field + one chip row). It moves content around; services, transport and polling semantics do not change.

## Requirements

- **RF1 — One list.** `screens/TelemetryAdvancedScreen.tsx` (+ test) and `components/ExplorerEntry.tsx` (+ test) are deleted. `DataSegment` becomes `'sensors' | 'history'`; `DATA_SEGMENTS` = Sensores, Historial. Home links that pointed to `{ segment: 'live' }` point to `{ segment: 'sensors' }`. `TelemetryAdvancedScreenProps` is removed from `navigation/types.ts`.
- **RF2 — Driving view kept.** The driving view (P1-17: 2-3 large values from the pins, else the first identified sensors) moves unchanged to a new `components/DrivingPanel.tsx`, which owns its polling (`useLiveReadings` of only those refs, gated by `usePollingActive`, keep-awake while connected) — the same refs and the same hook as the removed screen. The pure ref choice is `lib/driving_refs.ts:drivingRefs(pinned, identifiedRefs, n)`. Until SPEC 0074 moves it to the En vivo tab, Datos → Sensores renders `DrivingPanel` (with the `CopilotToggle`) instead of the list while `useDrivingRestricted()` is true.
- **RF3 — Compact header (R4).** `ExplorerScreen` header = `CopilotToggle` (only while driving, as today) + search + **one** horizontal chip row: «Todos N», «Favoritos», «Disponibles N», «Protegidos N», «No compatibles N», «Sin identificar N», «SAE», «Fabricante», then the grouping chips. The four counters become chips (testIDs `explorer-counter-<filter>` and `explorer-count-*` kept; pressing the active one shows all again). The «N datos descubiertos» line is folded into the «Todos N» chip (`explorer-count-discovered`).
- **RF4 — Extended retry.** «Reintentar en sesión extendida» is shown only as the list header when the «Protegidos» chip is active (same gating: connected, not driving, protected > 0), with its result line.
- **RF5 — Collapsible groups.** Tapping a section header collapses/expands it (chevron + count stay visible); `lib/sensors_view.ts:collapseSections(sections, collapsed, query)` empties collapsed sections and ignores the collapse while a search is typed. Default grouping becomes «Por centralita» (per unit).
- **RF6 — One detail.** A row tap pushes `Dashboard` with `{ ref: item.key }`; the `ExplorerDetail` modal is deleted. `DashboardScreen` gains a new `components/SensorDetailInfo.tsx` below the chart: description, «Valor normal» (`normalRangeText`), state badge + help + `supportExplanation`, «Pisado: N %» (`usePedalTravel`), fuel cross-check (`fuelCrossCheckText`), «Añadir a telemetría» (pin, same rules/labels as the old modal) and «Detalle técnico» (code, unit of origin, catalog, formula, unit, update rate). The item comes from `loadExplorerItems()` by key; without discovery only what the catalog gives is shown. The Dashboard keeps its 500 ms `useAutoRefresh` + `usePollingActive`; when the ref has a fuel companion (`fuelCompanion`) the same tick also reads the companion (as the old modal did while open).

## Out of scope

- Merging star and pin (SPEC 0074). The list rows keep the star only; pinning is in the detail.
- Moving the unit identification cards out of the list header (SPEC 0075).
- Any service, transport or polling change beyond RF6's companion read.

## Acceptance criteria

1. **AC1** `DataScreen` has two segments; no `TelemetryAdvanced`/`ExplorerEntry` import remains (type-check).
2. **AC2** `drivingRefs` unit tests: pins first (only identified ones), fallback to the first identified, cap n. `DrivingPanel` test: renders large values from readings; Datos → Sensores shows it while driving and the list when co-pilot is on.
3. **AC3** Explorer: chips carry the counts and filter; retry button only under «Protegidos»; a section header collapses its rows; a search shows rows of collapsed sections.
4. **AC4** Row tap calls `navigate('Dashboard', { ref })`; no `explorer-detail` modal exists.
5. **AC5** `SensorDetailInfo`/`DashboardScreen` tests: formula, rate, «Valor normal», protected reason, pedal line, fuel cross-check, pin toggles via the widget store.
6. **AC6** `.\scripts\check.ps1` green (80 % coverage).
7. **AC7 — manual user verification**: on the phone the header leaves most of the screen to the list; opening a sensor from Sensores, Home tiles and widgets lands on the same detail.

## Affected files

`screens/ExplorerScreen.tsx` (+ test), `screens/DashboardScreen.tsx` (+ test), new `components/SensorDetailInfo.tsx` (+ test), new `components/DrivingPanel.tsx` (+ test), new `lib/driving_refs.ts` (+ test), `lib/sensors_view.ts` (+ test), `screens/DataScreen.tsx` (+ test), `navigation/types.ts`, `screens/HomeScreen.tsx` (+ test), deleted `screens/TelemetryAdvancedScreen.tsx`, `components/ExplorerEntry.tsx` and their tests. Docs: `.claude/PROJECT_MAP.md` rows «Sensores view», «Advanced telemetry», «Screens and navigation»; `docs/index.html` one row.

## Closing notes

Implemented as specified. The Dashboard reads the fuel companion on every tick, even if discovery did not find it; an absent code is flagged unsupported for the session after one request. AC1-AC6 verified by tests and `check.ps1` (207 suites, 2,792 tests); AC7 is manual user verification.
