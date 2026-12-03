# SPEC 0058: «Sensores» view and quick access

**Status:** active (implemented headless 2026-12-03; manual verification on the phone pending) · **Estimated Effort:** M (1-2 days) · **Depends on:** SPEC 0057 (merged). Coordinates with SPEC 0056 (PR #2, open).

## Problem

The user cannot easily see which sensors the car offers, reach the ones they care about, or understand the locked ones. The Explorer (`screens/ExplorerScreen.tsx`) is the only list of everything discovery found, but it is a stacked detail reached through small «Explorar datos del coche» links, it is a flat list, and its counters are read-only. Favourites only live inside the Explorer and are not shown anywhere else. The Home widgets are capped at 3 without a written reason.

## Goal

1. **One obvious place, «Sensores»**: every discovered code, grouped by category or by ECU, with counters at the top that are also filters.
2. **Quick access**: star a sensor wherever it appears, see favourites with live values on Home, and one-tap presets built from what the car really offers.

## Design

### Placement of «Sensores»
- The existing `Explorer` route is kept (no new route, links keep working) and becomes the «Sensores» view: header title «Sensores», optional route param `{ filter?: SensorsFilter }`.
- It is **not** a sixth tab: `MainNavBar` already caps the label scale because 5 tabs do not fit at 130 % font size (`NAV_LABEL_MAX_SCALE`), and a 6th tab would fall below the 48 dp target. Instead Home gets a prominent «Sensores de tu coche» card with the four counters; tapping a counter opens Sensores with that filter. The `ExplorerEntry` links in Live/Diagnostics remain and are renamed «Ver todos los sensores».

### Sensores view
- Counters (tappable, `accessibilityState.selected`, tap again clears): **Disponibles / Protegidos / No compatibles / Sin identificar**. «Sin identificar» = no catalog definition (any support state), so it overlaps the others by design; the counter label says so in the a11y text.
- Grouping toggle: **Por categoría** (catalog category; no definition → «Sin identificar») / **Por centralita** (`ecuName`, engine first). `SectionList` with section headers carrying the count.
- Kept: states and badges (word + mark + color), search, «Reintentar en sesión extendida», empty state, visible-row polling, driving pause, detail sheet. Remaining chips: Todos / Favoritos / SAE / Fabricante.
- Star button on every row (toggles favourite without opening the detail).
- The detail sheet (`ExplorerDetail`) is not restructured, so SPEC 0056's «Valor normal» block drops in unchanged.

### Quick access
- **Favourites everywhere**: star toggle in Sensores rows, Live list rows (`TelemetryAdvancedScreen:SensorRow`) and the Dashboard. One store (`store/explorer_favorites_store.ts`) hydrated by a `useFavorites()` hook from any screen. The repository accepts multi-ECU keys (`DID:0030@7E1`), which today are dropped on reload.
- **Home «Acceso rápido»**: chip row `★ Favoritos | Temperaturas | Consumo | Arranque y batería` (a preset chip only appears if at least one of its sensors exists on the car) and up to `MAX_QUICK_TILES` = 4 value tiles (name, value + unit, state word + icon from `trafficBadge`). Only engine codes with a catalog definition are shown as tiles (invariant: other ECUs are never polled as telemetry); other favourites are reachable through «Ver todos» → Sensores filtered by Favoritos. Polls only when connected and focused (`usePollingActive`), through the same `useLiveReadings` call as the rest of Home (one tick, deduplicated refs).
- **Presets** are lists of codes in priority order (not category names, which SPEC 0056 may change), intersected with the car's SUPPORTED + identified codes:
  - Temperaturas: PID 05, 5C, 0F, 46, 3C.
  - Consumo: PID 5E, 10, 0D, 04, 2F.
  - Arranque y batería: PID 42, 0C, 05, 1F.
  Selecting a preset is non-destructive: it only changes what the row shows; favourites are untouched.

### Widget cap and BLE polling budget
- Home reads sequentially on one ELM327 channel at 1 Hz (`useLiveReadings`, tick skipped while the previous one is in flight). Budget: `HOME_POLL_BUDGET` = 9 reads per tick = 2 health refs + `MAX_WIDGETS` (3) + `MAX_QUICK_TILES` (4). Assuming ~80-120 ms per request over BLE with the Vgate (estimate, **unverified on the car**), 9 reads take ~0.7-1.1 s, which keeps about one refresh per second; more refs would make every value on Home refresh slower than 1 Hz. So `MAX_WIDGETS` stays at 3 and the quick row is capped at 4; a test ties the three constants to the budget.

## Acceptance criteria

- [x] AC1 Pure logic (`lib/sensors_view.ts`): counters (4) and state filters agree with `deriveState`; grouping by category and by ECU (engine first, stable order, counts per section); filters combine with search and favourites.
- [x] AC2 Pure logic (`lib/quick_access.ts`): each preset returns only codes that exist on the car, in preset order, capped at `MAX_QUICK_TILES`; presets with no match are hidden; favourites tiles exclude non-engine and unidentified keys; budget constants test.
- [x] AC3 Sensores view: counters filter (and toggle off), grouping toggle, star on row, route param filter; existing Explorer tests keep passing.
- [x] AC4 Star in Live rows and Dashboard toggles the same favourites store; multi-ECU keys survive reload.
- [x] AC5 Home: «Sensores de tu coche» card with counters opening Sensores filtered; «Acceso rápido» row with chips and tiles; no polling when disconnected or unfocused; state as word + icon.
- [x] AC6 `.\scripts\check.ps1` green.
- [ ] AC7 Look and per-frame performance on the phone: **manual user verification**.
- [ ] AC8 Real per-request BLE latency confirming the budget: **manual user verification**.

## Affected files

`lib/sensors_view.ts` (new), `lib/quick_access.ts` (new), `hooks/useFavorites.ts` (new), `components/QuickAccessSection.tsx` (new), `components/SensorsSummaryCard.tsx` (new), `components/FavoriteStar.tsx` (new), `screens/ExplorerScreen.tsx`, `screens/HomeScreen.tsx`, `screens/TelemetryAdvancedScreen.tsx`, `screens/DashboardScreen.tsx`, `components/ExplorerEntry.tsx`, `navigation/RootNavigator.tsx`, `navigation/types.ts`, `services/explorer_favorites_repository.ts`, `store/explorer_favorites_store.ts`, tests alongside. Not touched: catalog JSON, `sensor_catalog_schema.ts`, `lib/explorer_view.ts` internals that SPEC 0056 edits.

## Closing notes (2026-12-03)

Implemented as designed; `lib/explorer_view.ts` and the detail sheet are untouched, so SPEC 0056 drops in. Review fixes: state filters are applied after polling so a counter and its list always agree; quick tiles show no value when disconnected. Found on the way: favourites with multi-ECU keys (`@7E1`) were dropped on reload, and a star before the store loaded would overwrite the saved list; both fixed. `scripts/check.ps1` aborts when run from a non-console PowerShell host (Jest's stderr becomes a NativeCommandError); its steps were run by hand. Pending: AC7 and AC8 (manual user verification on the phone).
