# SPEC 0072 — Navigation shell: four tabs with segments

Status: completed 2026-12-07 (AC8 pending manual user verification) · Estimated effort: M (1 day) · Depends on: 0071 committed (the `sweep-background` session edits `packages/` now; start only when `git log` shows its commit) · Analysis: `docs/research/2026-12-07_ui_architecture.md` (§5, §7) · Followed by: 0073 (one sensor list), 0074 (En vivo tab), 0075 (Coche: Resumen + Centralitas), 0076 (Averías compaction), 0077 (advanced tools + Ajustes cleanup)

Validation: /prompt-score 9/10 (clarity 9, specificity 9, context 9, actionability 9, scope 8), 2026-12-07.

## Objective

The app has five tabs plus a stacked «Sensores» screen, and the recent features (0061-0069) made each tab a long page: Inicio ≈ 4 screen heights, Diagnóstico up to 6 after a fault read, Ajustes up to 15 with «Opciones avanzadas» open (estimates and method in the analysis, §1-2). This SPEC builds only the **skeleton** of the new structure, moving existing screens without changing what they show:

- **4 tabs**: «Inicio» (`Home`, unchanged content until SPEC 0074), «Coche» (`Health`), «Datos» (`Explorer`), «Ajustes» (`Settings`).
- A reusable **segmented control** so a tab can hold 2-4 sub-views instead of one long page.
- «Coche» = today's `HealthScreen` split into two segments: «Averías» (the faults group) and «Salud» (the «Salud del coche» and «Seguimiento e informes» groups).
- «Datos» = three segments: «Sensores» (today's `ExplorerScreen`), «En vivo» (today's `TelemetryAdvancedScreen` body, temporary until SPEC 0073 merges both lists) and «Historial» (today's `HistoryScreen`).
- A `segment` route param so links open the right sub-view (Home's «Chequeo de 2 min» opens Coche → Salud instead of the top of a long page).

## Requirements

- **RF1 — Tabs.** `components/MainNavBar.tsx:MainNavTarget` becomes `'Home' | 'Health' | 'Explorer' | 'Settings'`; `MAIN_NAV_ITEMS` labels «Inicio», «Coche», «Datos», «Ajustes» with Ionicons pairs `home`/`home-outline`, `car`/`car-outline`, `list`/`list-outline`, `settings`/`settings-outline`. `switchTab` semantics unchanged: the stack stays `[Home]` or `[Home, tab]` and Home is never unmounted.
- **RF2 — Routes.** `navigation/types.ts:RootStackParamList`: `Health: { segment?: CarSegment } | undefined`; `Explorer: { filter?: SensorsFilter; segment?: DataSegment } | undefined`; routes `TelemetryAdvanced` and `History` are removed (their bodies live in Datos); `HistoryDetail`, `Dashboard`, `Devices`, `Logs`, `Diagnostic` stay stacked. `CarSegment = 'faults' | 'health'`, `DataSegment = 'sensors' | 'live' | 'history'`, exported from `navigation/types.ts`. Every caller of a removed route is updated (today: `HomeScreen` `navigate('TelemetryAdvanced')` x2 → `navigate('Explorer', { segment: 'live' })`); type-check must catch any other.
- **RF3 — `components/ui/SegmentedControl.tsx`.** Props: `segments: ReadonlyArray<{ key: string; label: string }>`, `value`, `onChange`, `testID`. One row, equal-width items, each ≥ `touch.minTarget` (48 dp) high, `accessibilityRole="tab"` with `accessibilityState.selected`, container `accessibilityRole="tablist"`; built on `PressableScale`; colors and font sizes only from `theme/tokens.ts` (`theme/no_literal_styles.test.ts` must pass); no animation of the selection (UI step 9: tabs are not animated).
- **RF4 — Segment state.** A tab's active segment comes from `route.params.segment` (default: first segment); pressing a segment calls `navigation.setParams({ segment })`. **Only the active segment is mounted**: switching unmounts the previous body, so its polling (`useExplorerReadings`, `useLiveReadings` in the En vivo list) and the sweep/health hooks stop exactly as when leaving a screen today. The segmented control sits below `ScreenHeader` and above the segment body; it is not part of any scrolled list.
- **RF5 — Coche.** `HealthScreen` renders the `CopilotToggle` and the driving banner once above the segmented control, then: «Averías» = `DtcSection`; «Salud» = `HealthCheckSection`, `PreItvSection` (flag), `UsedCarSection`, `TripSection`, `DriftSection`, `ReportSection`. The «Ver todos los sensores» `ExplorerEntry` at the end is removed (Datos is now a tab). Section components and their testIDs are unchanged.
- **RF6 — Datos.** New `screens/DataScreen.tsx` is the `Explorer` route's component (wrapped by `withTabBar('Explorer', …)`, `ScreenHeader` «Datos», no native header). Segment «Sensores» renders `ExplorerScreen` with the incoming `filter`; «En vivo» renders `TelemetryAdvancedScreen` (its `ExplorerEntry` footer calls `setParams({ segment: 'sensors' })`; the component itself is removed in 0073); «Historial» renders `HistoryScreen` (its rows still push `HistoryDetail`). Home links that open Sensores with a filter (`SensorsSummaryCard`, «Ver todos mis favoritos») keep working via `navigate('Explorer', { filter, segment: 'sensors' })`; since Explorer is now a tab, they go through `switchTab`-compatible navigation (stack `[Home, Explorer]`).
- **RF7 — Deep links from Home.** «Chequeo de 2 min» and «Revisar coche de segunda mano» → `navigate('Health', { segment: 'health' })`; any fault link → `{ segment: 'faults' }`.
- **RF8 — Driving.** No rule changes: `useDrivingRestricted` gates as today inside each body (`ExplorerScreen`, `HealthScreen`, `TelemetryAdvancedScreen:DrivingView`, `SettingsScreen`). The segmented control itself stays usable while driving (it only switches views; no reads start).

## Out of scope

- Any content change inside Home, Explorer, the En vivo list, the fault card or Settings (SPECs 0073-0077). No new reads, no service/transport/polling changes.
- New segments «Resumen», «Centralitas» (0075) and «Viajes» (0074).
- Raising `NAV_LABEL_MAX_SCALE` (re-check after 0074 when labels are final).
- Swipe between segments (no gesture library; SPEC UI step 9 rejected Reanimated).

## Acceptance criteria

1. **AC1** `MainNavBar` renders exactly 4 items in the order Inicio, Coche, Datos, Ajustes; `switchTab` tests cover Home → Explorer → Settings → Home with the stack ending `[Home]` (`MainNavBar.test.tsx`, `RootNavigator.test.tsx`).
2. **AC2** `SegmentedControl` test: renders all labels, `onChange` fires with the key, selected item has `accessibilityState.selected === true`, every item's height style ≥ `touch.minTarget`.
3. **AC3** Coche: with no param the «Averías» body (`health-dtc`) is rendered and `health-check` is not; with `segment: 'health'` the opposite; switching segments calls `setParams`.
4. **AC4** Datos: default segment renders `explorer-screen`; `segment: 'live'` renders `telemetry-advanced-screen` and not `explorer-screen`; `segment: 'history'` renders the History empty state or list; a `filter` param reaches `ExplorerScreen`.
5. **AC5** Only the active segment is mounted: switching Datos from «Sensores» to «Historial» unmounts `ExplorerScreen` (its polling hook cleanup runs; asserted with a mocked `useExplorerReadings` or by the testID being absent).
6. **AC6** Home links: `home-action-health-check` navigates to `Health` with `{ segment: 'health' }`; `home-open-telemetry` and the widget «Añadir» navigate to `Explorer` with `{ segment: 'live' }`.
7. **AC7** `npm run type-check`, `npm run lint` and mobile Jest with the 80 % coverage threshold pass (`.\scripts\check.ps1`).
8. **AC8 — manual user verification**: on the phone (or emulator with `SIM:` scenario), the four tabs, both Coche segments and the three Datos segments open; back from a stacked detail returns to the same segment; tab labels fit at the default font scale.

## Affected files (from `.claude/PROJECT_MAP.md`)

- `navigation/RootNavigator.tsx:withTabBar` (+ `RootNavigator.test.tsx`), `navigation/types.ts:RootStackParamList`
- `components/MainNavBar.tsx:MAIN_NAV_ITEMS`/`MainNavTarget`/`switchTab` (+ test)
- new `components/ui/SegmentedControl.tsx` (+ test); `components/ui/icons.ts:IconName` if the new icons need adding
- `screens/HealthScreen.tsx:HealthScreen` (+ test), new `screens/DataScreen.tsx` (+ test)
- `screens/ExplorerScreen.tsx` (props: filter from the parent instead of its own route), `screens/TelemetryAdvancedScreen.tsx` (footer link), `screens/HistoryScreen.tsx` (navigation prop type)
- `screens/HomeScreen.tsx` (navigate targets only)
- Docs on close: `.claude/PROJECT_MAP.md` rows «Screens and navigation», «Diagnostics tab», «Sensores view», «Advanced telemetry»; `docs/index.html` (one row); `PROJECT_METADATA.json` test counts.

## Design notes

- Route names `Home`, `Health`, `Explorer`, `Settings` are kept (map rule: renaming tab routes breaks links); only two routes disappear, and the type-checker lists their callers.
- Before writing code, grep every caller of `MainNavTarget`, `isMainNavTarget`, `navigate('TelemetryAdvanced'` and `navigate('History'` in `src/` and their tests (CLAUDE.md §35).
- `lib/nav_log.ts:createRouteChangeDetector` logs route names; segment switches are not logged (setParams keeps the route). Acceptable for this SPEC.

## Closing notes

Implemented as specified; `useSegment` keeps the active segment in local state and mirrors it to `setParams`, so deep links arriving while mounted switch it. AC1-AC7 verified by tests and `check.ps1` (205 suites, 2,793 tests); AC8 (phone look and feel) is manual user verification.
