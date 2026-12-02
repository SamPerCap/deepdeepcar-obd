# SPEC: Telemetry UI driven by the discovered catalog + product identity redefinition in docs

## Objective
Make the telemetry screens (Home, Advanced telemetry, per-sensor Dashboard, pinnable widgets) be fed by the real list of identified sensors of the vehicle (SQLite discovery x bundled catalog, SPECs 0032/0033) instead of the 3 hardcoded HVAC DIDs, and update the project identity documentation to the product redefinition: generic telemetry and diagnostics for any vehicle.

## Problem/Context
After 0032 (identification) and 0033 (generalized reading), the UI is still wired to the static 3-sensor catalog. Actual state verified:
- `TelemetryAdvancedScreen.tsx:21` — `CATALOG_DIDS = SENSOR_CATALOG.map(...)`: the advanced view lists exactly 3 sensors, regardless of what the real car ignores or discovers.
- `HomeScreen.tsx:117` — `<SensorMenu sensors={SENSOR_CATALOG} .../>`: the Home menu is the 3 HVAC panels the user asked about (2026-07-22), the origin of this SPEC series.
- `sensor_display_catalog.ts:28` — `DEFAULT_PINNED = ['IDE00193','IDE00201','IDE00202']` and `normalizePinned()` filters to `DISPLAY_META` (only 3 DIDs): it is impossible to pin anything that is not HVAC.
- `DashboardScreen` receives `{ sensor: SensorCatalogEntry }` via navigation (`HomeScreen.tsx:45-47`): it only knows how to render static-catalog entries.
- Discovery already persists its result in SQLite by `(vehicleId, ecuAddress)` (`discovery_repository.ts`), and the Settings screen (SPEC 0028) already runs and lists it — but no telemetry screen consumes it.
- Outdated identity: `CLAUDE.md §1` still says "reads vehicle data (sensors, DTCs, HVAC)" with the Seat Ibiza as the central reference; `README.md` and `docs/index.html` likewise. The redefinition (2026-07-22) only lives in session memory.

## Functional Requirements
- [x] RF1: Unified UI data source: a hook/selector (`useIdentifiedCatalog()` or equivalent fixed by the Architect) that reads the persisted `DiscoveredCode`s, applies `identifyCodes()` (0032) and exposes the vehicle's sensor list: identified (with name/unit/category) and unidentified (technical label + payload). If there is no discovery yet, it exposes the curated VAG catalog as fallback (the 3 HVAC remain visible by default — generalization, not deletion) plus a notice "ejecuta el descubrimiento en Ajustes" (run discovery in Settings).
- [x] RF2: `TelemetryAdvancedScreen` now lists that whole source: categories derived from the catalog (existing `listCategories`/`filterByCategory` pattern, generalized), status chip for unidentified ones ("Sin identificar" — Unidentified), pinning available for any identified sensor (those without a formula are not pinnable — there is no value to plot).
- [x] RF3: Generalized Home: the HVAC `SensorMenu` is replaced by the catalog-driven entry (same component fed by RF1, or a prominent access to the advanced view — exact composition decided by the Architect while keeping the Revlink shell from 0025). The 3 HVAC sensors appear if they are in the catalog/discovery, like any other.
- [x] RF4: Generalized pinning: `DEFAULT_PINNED`/`normalizePinned` are no longer limited to the 3 DIDs — the default becomes the first N identified-with-formula sensors of the vehicle (or the VAG fallback if there is no discovery); `MAX_WIDGETS=3` is kept. The existing pin storage (`widget_repository`) persists `kind`+`code` refs (backward-compatible migration of pins saved in the current DID format — the Architect specifies the migration with a grep of the real persisted format).
- [ ] RF5 (DEFERRED to SPEC 0035 — see Scope reconciliation): `DashboardScreen` accepts any identified sensor (PID or DID) via the generic ref from 0033, keeping the three existing render forms (`gauge`/`line`/`boolean` from `sensor_display_catalog.ts`) with reasonable defaults for standard sensors without curated `DISPLAY_META` (the Architect fixes the heuristic: e.g. line by default, gauge if min/max exist).
- [x] RF6: Identity redefinition in docs: `CLAUDE.md §1` (Purpose), `README.md` and the intro of `docs/index.html` reflect the new goal — "diagnostics and telemetry of any vehicle via auto-discovery with an offline catalog; VAG/Ibiza as the first curated vehicle, not as the product goal". The Home button "Diagnóstico BLE (RF7)" is renamed to a user-facing label ("Probar conexión", Test connection) keeping its testID and function (hardware validation of 0024 is still pending).

## Non-Functional Requirements
- The Revlink design system (tokens/patterns from 0025-0027) is kept — this SPEC recomposes screens, not a restyle.
- Pure presentation + hooks: screens still have no domain logic; everything computable lives in testable pure `lib/`.
- No hardware for the core: everything verifiable with SQLite/`identifyCodes` and mocked readings; the final look on device is a manual CA.
- Zero new dependencies.

## Acceptance Criteria
- [x] CA1: with a simulated discovery in SQLite (PIDs 0C/0D SUPPORTED + DID 0093 SUPPORTED + an unknown PID SUPPORTED + several NOT_SUPPORTED), the advanced view lists RPM, speed and HVAC pressure identified with name/unit, the unknown one as "Sin identificar", and none of the unsupported ones.
- [x] CA2: without persisted discovery, the advanced view and Home show the VAG fallback (3 HVAC sensors) plus the discovery notice — no screen is left empty or crashes.
- [x] CA3: pinning an identified standard PID shows it in the Home grid with a live reading (reading mocked in test; real in CA6).
- [x] CA4: pins persisted with the old format (HVAC DIDs) survive the RF4 migration and keep being shown.
- [x] CA5: full mobile suite green; the existing tests of `HomeScreen`/`TelemetryAdvancedScreen`/`DashboardScreen`/`usePinnedWidgets` that are affected are updated in the same cycle (caller grep mandatory in the contract, rules `docs/LESSONS.md §35/§36`).
- [ ] CA6 (PENDING — manual, user verification, with hardware): in the real car after a discovery, Home shows live telemetry of standard (non-HVAC) vehicle sensors and the Dashboard of one of them renders with plausible values.
- [ ] CA7 (PENDING — manual, user verification): the visual composition of Home/Telemetry on device respects the Revlink look (no gross visual regression with respect to the current screenshots).

## Architectural Constraints
- Clean Architecture: RF1 is an application hook over a repository + pure `identifyCodes`; screens consume props/hooks.
- The RF1 fallback avoids the empty state without inventing data: curated catalog != simulated readings (project rule since 0025: "connected to real state, never simulated").
- Zero new dependencies.

## Affected Files (planned)
- `packages/mobile/src/hooks/useIdentifiedCatalog.ts` (NEW — RF1)
- `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx`, `HomeScreen.tsx`, `DashboardScreen.tsx` (MODIFIED)
- `packages/mobile/src/components/SensorMenu.tsx`, `TelemetryWidgetGrid.tsx`/`TelemetryWidgetCard.tsx` (MODIFIED according to the Architect's composition)
- `packages/mobile/src/lib/sensor_display_catalog.ts` (MODIFIED — RF4/RF5), `packages/mobile/src/services/widget_repository.ts` (MODIFIED — pin migration)
- `packages/mobile/src/navigation/types.ts` (MODIFIED — generic Dashboard params)
- `CLAUDE.md`, `README.md`, `docs/index.html` (MODIFIED — RF6)
- Tests for all of the above.

## Scope reconciliation (2026-07-22, orchestrator — cut anticipated by this same SPEC)
The Architect assessed the size as high-M bordering on L and applied the cut that this SPEC's self-assessment section already named as the natural one: **RF5 (generic Dashboard for any sensor) is deferred to its own SPEC 0035**, together with the CA6 clause that exercises it ("the Dashboard of one of them renders with plausible values"). `DashboardScreen.tsx`, `navigation/types.ts` and `DashboardScreen.test.tsx` are not touched in this cycle; the Dashboard keeps working for the current VAG entries via the existing flow. INSIDE scope remain: RF1-RF4 and RF6, CA1-CA5 (headless), CA6 (without the Dashboard clause) and CA7 (manual). Full justification: contract §0/§11.1.

## Dependencies / order
- Depends on SPEC 0032 and SPEC 0033 completed. Closes the redefinition series (except RF5 -> SPEC 0035).
- CA6 shares the pending hardware session with 0024 RF7 and 0033 CA6 (a single car session can validate all three).

## Estimated Effort
- [X] M — recomposition of 3 screens + 1 new hook + pin migration, no new domain; expected agent wall-clock range 40-70 min (`docs/LESSONS.md §2`; it is the SPEC with the most UI surface and the most affected pre-existing tests in the series).

## prompt-score calibration notes (self-assessment)
- Clarity 9 · Specificity 8 (all current coupling points cited with file:line; two compositions are left to the Architect with their rules) · Context 9 (dated redefinition + verified actual state) · Actionability 8 (concrete RF1-RF5; pin migration requires a prior grep, specified) · Scope 7-8 (high M — it is the largest of the series; if the Architect sees it as L, splitting the generic Dashboard (RF5) into its own SPEC 0035 is the natural cut). **Score ≈ 8.2/10 -> PASSES.**

## Closing (2026-07-22)

Completed with the anticipated scope cut: RF1-RF4 and RF6 delivered; RF5 (generic Dashboard) deferred to SPEC 0035 (backlog). Home and Advanced telemetry are now fed by the identified catalog (SQLite discovery x 0032 catalog, curated VAG fallback without simulated readings); the HVAC SensorMenu disappears and its 3 sensors become normal catalog entries; pins migrate to canonical refs with verified backward compatibility; the product identity is redefined in CLAUDE.md/README/index.html.

Verified figures (orchestrator, 2026-07-22): mobile 476/476 tests (55 suites, +29 net), coverage 91.91% statements; backend 715/715 unchanged; tsc clean. Review: CHANGES_REQUIRED with 2 findings (intent regression in a usePinnedWidgets test after the DEFAULT_PINNED change, fixed by seeding state below the cap; backlog 0035 missing, created) -> both closed and re-verified: CONFIRMED_CLOSED -> APPROVED.

CA6/CA7 pending manual user verification on device (same hardware session as 0024 RF7 and 0033 CA6).

## Retrospective

**Estimated vs. actual**: high-M bordering on L / 40-70 min nominal -> ≈70-80 min actual wall-clock (high end, see `docs/LESSONS.md §2`, 12th datapoint). The scope cut anticipated by the SPEC itself was applied as is (RF5 deferred to SPEC 0035); the upward deviation comes from the post-Review fix round (2 findings) plus a file-recovery incident, neither indicative of poor calibration of the M range itself.

**What went well**: the Architect generalized `getDisplayMeta` in such a way that 5 modules/hooks (`TelemetryWidgetGrid`, `TelemetryWidgetCard`, `usePinnedWidgets`, `useLiveReadings`, `widget_store`) were left intact — CA3 came for free. Tests∥Dev again came out green first time against the persisted contract (4th consecutive cycle of the "NEVER Fable" exception in Architect+Dev without exhausting the session limit, `docs/LESSONS.md §40`).

**What went wrong (2 new findings, see `docs/LESSONS.md §45` and `§46`)**:
1. The contract's test-by-test table (§9) classified `usePinnedWidgets.test.tsx` as "GREEN by design" looking only at its shape dependency on `DEFAULT_PINNED` (symbolic use), without distinguishing that one of its cases also depended on the LITERAL VALUE `'IDE00193'` — when migrating `DEFAULT_PINNED` to canonical refs, that literal stopped being a member and the test passed through the wrong branch (unpin coverage silently lost). Trivial 1-line fix, applied by the orchestrator.
2. A badly escaped `mv` by Docs (paths with unescaped `&&`/backslashes in PowerShell) renamed the SPEC to a corrupt file name instead of moving it to `specs/completed/`. Docs honestly reported "the file does not exist" — but the content was still intact under the corrupt name. The orchestrator located it by inventorying the tree with `find` and restored it to the correct name with no data loss.

**New live rule**: extension of the Architect bullet (§35/§36/§44) in `CLAUDE.md` to require that the test-by-test table distinguish shape dependency vs. literal-value dependency when the contract changes the CONTENT of a shared constant; and a destination-verification note after any `mv` of a SPEC file (`CLAUDE.md`, verification commands section).

**Closing of the 0032-0034 series**: with this SPEC the product redefinition started in 0032 (identification catalog) and continued in 0033 (generalized live reading) is complete — Home and Advanced telemetry no longer depend on the static 3-sensor HVAC catalog. SPEC 0035 (generic Dashboard for any sensor) remains pending, already created in `specs/backlog/`, plus the manual hardware verification (CA6/CA7 of this SPEC, shared with 0024 RF7 and 0033 CA6).
