# SPEC 0075 — Coche: Resumen and Centralitas segments, unit detail, discovery moved from Ajustes

Status: completed 2026-12-07 (AC7 pending manual user verification) · Estimated effort: M (1 day) · Depends on: 0074 (commit 9114166) · Analysis: `docs/research/2026-12-07_ui_architecture.md` §4.3, §5.1, §5.3 (Coche wireframes), §7 · Followed by: 0076 (Averías compaction)
Validation: /prompt-score 8/10 (clarity 9, specificity 9, context 9, actionability 9, scope 6), 2026-12-07.

## Objective

After 0074 the vehicle card, the quick fault read and the health shortcuts are on no screen, and a car's units live in four places (identification cards as the Sensores list header, faults in Averías, discovery and sweep in Ajustes). This SPEC gives «Coche» two new segments: **Resumen** (first, default: vehicle, fault state, quick actions, units line) and **Centralitas** (discovery + one row per unit, each opening a stacked **unit detail**). Discovery leaves Ajustes. Services, transport and polling semantics do not change; Coche starts no polling loop.

## Requirements

- **RF1 — Segments.** `CarSegment = 'summary' | 'faults' | 'health' | 'units'`; `CAR_SEGMENTS` = Resumen, Averías, Salud, Centralitas (Resumen default). Existing deep links (`{ segment: 'faults' }` from En vivo's status line, `'health'`) keep working; an unknown param falls back to Resumen (`resolveSegment`).
- **RF2 — Resumen** (`components/CarSummary.tsx`, first viewport, no scrolling needed on a 680 dp screen): compact `VehicleInfoCard` (new `compact` prop, min height 140; vehicle from `vehicleFromVin(vin from the quick read or the used-car check)`, wireframe only for SEAT); fault status row (`faultSummary(dtc, milOn)` word + title; tap → Averías segment); «Leer averías» (`services/home_quick_read.ts:quickRead`, busy state, humanized error, disabled when disconnected or driving with `DRIVING_BLOCKED_MESSAGE` shown once by the screen) and «Chequeo de 2 min» (→ Salud segment); units line «Centralitas: N encontradas ›» (→ Centralitas segment; «Detecta los sensores para ver las centralitas» when there are none). No live battery/coolant values: they would need a polling loop here (they stay on En vivo's status line).
- **RF3 — Discovery state outside the screen.** New `store/discovery_store.ts` (`running`, `progress`, `error`) and `services/discovery_action.ts:startDiscovery(session)` (caller of `runDiscovery` only: sets running, forwards progress, humanizes the error, bumps a `revision` counter on success; a second call while running is a no-op). A segment switch or leaving the tab no longer loses the progress. `DidSweepSection` reads `running` from the store (the `discoveryRunning` prop is removed).
- **RF4 — Centralitas** (`components/CarUnits.tsx`): a discovery card (`components/DiscoveryCard.tsx`, moved from `SettingsScreen`: supported count of the engine report, other-ECU summary line, «Detectar sensores de mi coche», progress, error, `MoreInfo`; same testIDs with prefix `discovery-` instead of `settings-`), then one row per unit from `loadUnitIdentifications` + `unitCards` (engine first): name, address, fault word from the last read in `health_report_store` (`groupDtcsByUnit`: «N averías» / «sin averías» / «sin leer»), chevron → `UnitDetail { address }`. Units reload when the discovery `revision` changes.
- **RF5 — Unit detail** (new stacked route `UnitDetail: { address: string }`, `screens/UnitDetailScreen.tsx`, title = unit name): identification fields (from `unitCards`), that unit's faults from the last read (rows like Averías, or its note, or «Aún no se han leído las averías» + link to Averías), «Sensores de esta centralita: N ›» (N = supported codes of that ECU's discovery report) → `Explorer { segment: 'sensors', query: <unit name> }`. The DID sweep link is added in 0077.
- **RF6 — Sensores.** `ExplorerScreen` drops `UnitCardsSection` from its list header (component deleted) and accepts a `query` route param that sets the search text (as `filter` does).
- **RF7 — Ajustes** loses the «Sensores de mi coche» card; it still loads the engine report for the code list/JSON in «Opciones avanzadas» (moved by 0077).

## Out of scope

- Averías compaction (0076); the sweep move, global progress strip and Ajustes cleanup (0077).
- Live health values in Coche (would add a polling loop).

## Acceptance criteria

1. **AC1** `HealthScreen` tests: four segments in order, Resumen default, `{segment:'units'}` opens Centralitas, unknown → Resumen; only one segment body mounted.
2. **AC2** `CarSummary` tests: vehicle card compact with VIN-derived title; fault word from a stored report; «Leer averías» calls `quickRead` and is disabled when disconnected or driving (enabled with co-pilot); tapping the fault row / «Chequeo» / units line selects faults / health / units.
3. **AC3** `discovery_action` tests: running/progress/error transitions, no-op while running, revision bump on success, humanized error; `DiscoveryCard` tests port the Settings discovery tests.
4. **AC4** `CarUnits` tests: rows engine first with fault words for read / faultless / unread units; row press navigates to `UnitDetail { address }`.
5. **AC5** `UnitDetailScreen` tests: identification fields, faults of only that unit, unread state, sensors link with the unit name as query; `ExplorerScreen` applies a `query` param and no longer renders unit cards.
6. **AC6** `SettingsScreen` has no discovery card; `.\scripts\check.ps1` green (80 % coverage).
7. **AC7 — manual user verification**: on the phone Resumen fits the first viewport; a discovery started in Centralitas keeps its progress after switching segments.

## Affected files

New `components/CarSummary.tsx`, `components/CarUnits.tsx`, `components/DiscoveryCard.tsx`, `screens/UnitDetailScreen.tsx`, `store/discovery_store.ts`, `services/discovery_action.ts` (+ tests). Changed `screens/HealthScreen.tsx`, `navigation/types.ts`, `navigation/RootNavigator.tsx`, `components/VehicleInfoCard.tsx`, `components/DidSweepSection.tsx`, `screens/SettingsScreen.tsx`, `screens/ExplorerScreen.tsx` (+ tests). Removed `components/UnitCardsSection.tsx`. Docs: `.claude/PROJECT_MAP.md` rows «Screens and navigation», «Coche tab», «Identification card per unit», «Settings», «Sensores view»; `docs/index.html` one row.

## Closing notes

Implemented as specified. `FAULT_STATE_WORD`/`FAULT_STATE_ICON` moved from `HomeScreen` to `lib/home_summary.ts` (shared by En vivo and Resumen). AC1-AC6 verified by tests and `check.ps1` (214 suites, 2,817 tests); AC7 is manual user verification. `/code-review` (low): no findings.
