# SPEC 0077 — Advanced tools in one place and Ajustes cleanup

Status: completed 2026-12-07 (AC6 pending manual user verification) · Estimated effort: S/M (half a day to 1 day) · Depends on: 0076 (commit 6486d1b), 0071 (commit a40fc47) · Analysis: `docs/research/2026-12-07_ui_architecture.md` §2.6, §4.3, §5.2 (R2, R5, R7), §5.3 (AJUSTES wireframe), §5.4, §7 · Last SPEC of the 0072-0077 migration
Validation: /prompt-score 8/10 (clarity 9, specificity 9, context 9, actionability 9, scope 7), 2026-12-07.

## Objective

The DID sweep is a car action nested two levels deep in Ajustes; its background progress (0071) is a line on En vivo only; the raw engine code list is a non-virtualized `.map` (up to 15+ screens) next to the voltage profile; Ajustes has 6 groups. The user decided the sweep lives in **one** place. This SPEC moves the sweep to Coche → Centralitas «Avanzado», makes the progress strip global, moves the code list and JSON to a virtualized developer screen and leaves Ajustes with at most 4 groups (R2). Services, transport, polling and sweep semantics do not change (`DidSweepSection` already does not pause on unmount since 0071; it is moved, not changed).

## Requirements

- **RF1 — Sweep in one place.** `DidSweepSection` is rendered only inside a collapsed `Collapsible` «Avanzado: exploración de centralitas» (`car-units-advanced`) at the end of Coche → Centralitas. The `Health` route gains `advanced?: boolean`; with `true` the group starts open (`initiallyOpen`). The unit detail gets a row «Exploración de DIDs» → `Health { segment: 'units', advanced: true }`. Ajustes no longer renders it.
- **RF2 — Global progress strip.** `SweepSummaryLine` (same visibility rule as 0071: connected, a summary line exists, not every unit done unless one is running) is rendered once by `navigation/RootNavigator.tsx:withTabBar` above every tab's content (En vivo, Coche, Datos, Ajustes) instead of inside Home; it becomes pressable (`onPress`) and opens `Health { segment: 'units', advanced: true }`. Stacked details do not show it.
- **RF3 — Engine code list to Desarrollador, virtualized.** New stacked route `EngineCodes` (`screens/EngineCodesScreen.tsx`, title «Códigos del motor»): a `FlatList` of the engine discovery report rows (same row content and testIDs `settings-result-<kind>-<id>` as before) and «Copiar lista de códigos (JSON)» (`settings-copy-button`) as list header; empty state when there is no report; reloads on `discovery_store.revision`. Ajustes → Desarrollador gets a row «Lista de códigos del motor» (`settings-open-engine-codes`).
- **RF4 — Ajustes ≤ 4 groups.** In order: «Conexión» (Dispositivos row + co-pilot toggle), «Coche» (`VoltageProfileSection`), «Grabación y demo» (`RecordingSettingsSection`), «Desarrollador» (collapsed: Registros, Diagnóstico Bluetooth, Lista de códigos del motor). «Opciones avanzadas» and «Más opciones» disappear. A test counts the section headers (≤ 4).

## Out of scope

Changing the sweep, its pause rules or the background runner; the voltage profile itself; moving the simulator.

## Acceptance criteria

1. **AC1** Centralitas: «Avanzado» collapsed by default and holding `DidSweepSection` when opened; `{ advanced: true }` opens it; unit detail row navigates to `Health { segment: 'units', advanced: true }`.
2. **AC2** Global strip: rendered by `withTabBar` for a tab (and not by Home); pressing it navigates to `Health { segment: 'units', advanced: true }`; hidden when disconnected (existing 0071 tests kept).
3. **AC3** `EngineCodesScreen`: rows from the report (status chip and catalog name), copy JSON to the clipboard, empty state without a report, uses a `FlatList`.
4. **AC4** `SettingsScreen`: at most 4 section headers in the stated order; no `DidSweepSection`, no code list; Desarrollador row opens `EngineCodes`.
5. **AC5** `.\scripts\check.ps1` green (80 % coverage). `/code-review` checks the sweep keeps running when Centralitas unmounts (no new cleanup that stops it) and the strip adds no timers.
6. **AC6 — manual user verification**: on the phone the strip shows on every tab during a background sweep and opens the sweep; Ajustes fits about one screen.

## Affected files

New `screens/EngineCodesScreen.tsx` (+ test). Changed `components/CarUnits.tsx`, `screens/HealthScreen.tsx`, `screens/UnitDetailScreen.tsx`, `components/SweepSummaryLine.tsx`, `navigation/RootNavigator.tsx`, `navigation/types.ts`, `screens/HomeScreen.tsx`, `screens/SettingsScreen.tsx` (+ tests). Docs: `.claude/PROJECT_MAP.md` rows «Exploratory DID sweep», «Background DID sweep», «Settings», «Screens and navigation», «Coche tab»; `docs/index.html` one row; `docs/research/2026-12-07_ui_architecture.md` status line (migration done).

## Closing notes

Implemented as specified. The `advanced` param stays set after leaving Centralitas, so returning to it reopens «Avanzado» (harmless). AC1-AC5 verified by tests and `check.ps1` (216 suites, 2,826 tests); AC6 is manual user verification. `/code-review` (low): no findings.
