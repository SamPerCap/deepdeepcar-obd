# SPEC: Generic per-sensor Dashboard for any identified code (RF5 deferred from SPEC 0034)

## Objective
Make `DashboardScreen` accept any identified sensor of the catalog (PID or DID, including raw reading) via the canonical ref of SPEC 0033, keeping the three existing render forms (`gauge`/`line`/`boolean`) with the defaults heuristic for sensors without curated metadata — the RF5 that SPEC 0034 deferred due to a scope cut (see its "Scope reconciliation" section, 2026-07-22).

## Problem/Context
SPEC 0034 generalized Home and Advanced telemetry to the identified catalog, but `DashboardScreen.tsx` and `navigation/types.ts` were deliberately left intact (contract 0034 §11.1: high-M bordering on L, cut pre-authorized by the SPEC itself): the Dashboard still accepts `{ sensor: SensorCatalogEntry }` and therefore only knows how to render the derived VAG entries. An identified standard PID (e.g. RPM) is pinnable and readable in the grid, but since there is no typed navigation to Dashboard with a generic ref, it has no detail view.

Base already available (do not redo): canonical refs `'PID:0C'/'DID:0093'` + `readCode()` (0033), `getDisplayMeta` generalized to the 21 entries with defaults heuristic and odxId backward compat (0034, `lib/sensor_display_catalog.ts`), `useIdentifiedCatalog()` (0034).

## Functional Requirements
- [x] RF1: `navigation/types.ts` — the Dashboard param moves to a shape that admits a canonical ref (backward compat with the current `sensor` param or full migration of the call-sites; the Architect decides with a grep of all `navigate('Dashboard'` in `src/`). **Done**: full migration to `Dashboard: { ref: string }` (there was no runtime call-site with `sensor`; grep in contract §0). `RootNavigator` derives the title via `getDisplayMeta`.
- [x] RF2: `DashboardScreen` resolves the ref via `getDisplayMeta`/catalog and reads live via `readCode()` (0033), with the three existing vizKinds and the same defaults heuristic as the advanced view (line by default; gauge if curated min/max exist; boolean for BITFIELD). **Done**: reading via `readCodeByRef` (0033 mutex); render branches boolean->`BitfieldView` / numeric(gauge|line)->`LinearView` (gauge+chart superset, CA2xRF2 reconciliation decision in contract §1).
- [x] RF3: Unidentified (raw) sensors: minimal detail view with hex payload (`rawHex`/`sampleBytesHex` from 0033/0034), no chart (there is no numeric value), no crash. **Done**: `RawView` (testIDs `raw-ref`/`raw-payload`/`raw-empty`).
- [x] RF4: Entry points: tapping a pinned widget in the Home grid and tapping an identified row in Advanced telemetry navigate to the Dashboard with the ref (today the advanced row does not navigate — verify and wire). **Done**: additive `onOpen` prop on `TelemetryWidgetCard`/`Grid`; wired in `HomeScreen` and `TelemetryAdvancedScreen`.
- [x] RF5: The existing `DashboardScreen.test.tsx` tests are updated to the new shape preserving intent (contract with test-by-test table, rules §35/§36/§44). **Done**: mock `readSensor`->`readCodeByRef`, previous cases kept + 2 new (PID:0C, raw); +Card/Grid/Home onOpen. 5 new tests.

## Non-Functional Requirements
- Zero new dependencies, zero native changes, Revlink shell intact (recomposition, not restyle).
- Pure presentation + hooks; reading only via `readCode` (0033 mutex), never direct transport access (§44).

## Acceptance Criteria
- [x] CA1: navigating to the Dashboard with `'PID:0C'` shows the name "Régimen motor", unit rpm and a decoded mocked live reading (verified oracle from catalog 0032). **Verified by test** (`DashboardScreen.test.tsx`, sensorRef PID:0C case: title 'Régimen motor', `sensor-value`='1726 rpm', gauge present).
- [x] CA2: navigating with the current legacy param (VAG entry) renders EXACTLY as today (backward compat; existing tests kept in intent). **Verified by test** (IDE00201 line->gauge kept, IDE00202 boolean, 0027 theming intact).
- [x] CA3: unidentified ref -> raw view without crash. **Verified by test** (sensorRef `PID:FE` -> `raw-payload`='1AF8', no gauge, no throw).
- [x] CA4: full mobile suite green; typecheck clean. **Verified by the orchestrator**: 59 suites / 534 tests green, `tsc --noEmit` EXIT 0 (2026-07-29).
- [ ] CA5 (manual, user verification): on device, tapping a grid widget opens its dashboard and it looks correct (Revlink, no overflows). **IN PROGRESS — the visual bug reported (2026-07-30) was identified: the needle of the circular `Gauge` went off the canvas (the 270° sweep did not fit in the 120px viewBox). Fixed in SPEC 0039 (sized `GAUGE_VIEWBOX` + tested invariant). Stays `[ ]` until the user visually verifies on the new APK (§32); on confirmation this CA5 closes together with 0039 CA4.**

## Architectural Constraints
- Same layering pattern as 0034 (pure `services`/`hooks`, consuming screen).
- The contract must include the grep of Dashboard navigation call-sites (§35/§36) and must not introduce any read path outside the mutex (§44).

## Affected Files (planned)
- `packages/mobile/src/navigation/types.ts` (MODIFIED)
- `packages/mobile/src/screens/DashboardScreen.tsx` (MODIFIED/REWRITTEN per Architect)
- `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx` (MODIFIED — RF4 per-row navigation)
- `packages/mobile/src/screens/HomeScreen.tsx` or `components/TelemetryWidgetGrid.tsx` (MODIFIED — RF4 widget tap)
- `packages/mobile/src/screens/DashboardScreen.test.tsx` + tests of the above (UPDATED)

## Dependencies / order
- Depends on SPECs 0032/0033/0034 completed. Last piece of the redefinition series.
- CA5 can be validated in the same pending device/car session (0024 RF7, 0033 CA6, 0034 CA6/CA7).

## Estimated Effort
- [X] S/M — one screen + typed navigation + wiring of two entry points, over an already generalized base; expected agent wall-clock range 25-50 min (`docs/LESSONS.md §2`).

## prompt-score calibration notes (self-assessment)
- Clarity 9 (scope = exactly the deferred RF5, with a citation of the cut) · Specificity 8 (refs, modules and heuristics named with their origin; param decision delegated to the Architect with the rule that governs it) · Context 9 (what was left out and why, verified in contract 0034 §11.1) · Actionability 8 · Scope 9 (genuine S/M). **Score ≈ 8.6/10 -> PASSES.**

## Retrospective

**Result**: green first time, 0 deltas. Tests (Sonnet) + Dev (Opus) in parallel on disjoint files (`tests/` vs `src/`) against the exact contract (`0035_contract.md`); both landed without friction. Suite 529->534 (+5), typecheck EXIT 0, mobile coverage 92.23%. The orchestrator's independent verification (git diff of each file + suite + typecheck) confirmed the self-reports.

**Wall-clock**: Tests ~207s, Dev ~150s (parallel) -> core ~3.5 min; plus the orchestrator's architecture/verification/docs. Well below the SPEC's estimated range of 25-50 min — another datapoint confirming the calibration "count ~4-5x less" (`docs/LESSONS.md §2`): the SPEC's number was still reasoning in translated person-hours, not in parallel agent minutes.

**What went well**:
- The CA2xRF2 reconciliation decision (contract §1: the detail branches boolean-vs-numeric, not the three forms of the compact card) was made BEFORE orchestrating, with the real catalog data (IDE00201 `vizKind:'line'` but historical gauge render) on the table. It avoided a late red on CA2. Confirms "apply up front the mitigation the design already prescribed" (§4).
- The contract §0 call-site grep revealed that NO runtime code navigated to Dashboard (dead entry point since the Home redesign 0025) -> enabled the FULL migration of the `{sensor}`->`{ref}` param without a backward-compat layer on the route, and confirmed that `RootNavigator.test.tsx` does not invoke Dashboard's `options` function (it was not breaking). Rule §35/§36 applied properly.

**What to watch (evidence -> LESSONS.md §47)**: `PROJECT_METADATA.json` carried **unpropagated drift** — it recorded mobile at 476 tests/55 suites (SPEC 0034) but the REAL baseline measured this session was 529/59. The ~53 intermediate tests came from the commits of the real-hardware session (bugfixes that originated backlog 0036-0038), applied **outside an `/orchestrate-feature` cycle** and therefore without going through the Docs step that updates the metadata. The orchestrator detected it by MEASURING the baseline before trusting the recorded number, and documented it honestly instead of writing `529+5` on a false base. See §47.

**Live rules**: none new to CLAUDE.md. This cycle confirms existing rules (exact contracts = green first time; grep of all call-sites §35/§36; measured not estimated coverage §26; programmatic verification of metadata §36). The drift datapoint is evidence (§47), not a new rule.
