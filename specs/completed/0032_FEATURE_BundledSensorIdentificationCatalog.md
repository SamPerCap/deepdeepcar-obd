# SPEC: Bundled identification catalog (standard OBD-II + curated VAG) and identification layer for discovered codes

## Objective
Replace the hardcoded catalog of 3 HVAC sensors with a bundled, offline identification catalog — standard OBD-II Mode 01 PIDs (universal, any vehicle) + a curated per-OEM DID base (VAG as the seed) — plus a pure `identifyCodes()` layer that cross-references the codes discovered by `CodeDiscoveryService` against that catalog to produce the list of identified sensors that will feed the generic telemetry (SPECs 0033/0034).

## Problem/Context
Product redefinition (2026-07-22, user decision): the goal of the app is no longer to diagnose the Ibiza's air conditioning but to **diagnose and obtain telemetry from any vehicle**, reading all possible sensors via auto-discovery. Code identification will be **offline with a bundled catalog** (explicit user decision over online lookup or reverse-engineering tooling, which are out of scope for now). The HVAC flow is **generalized**: its 3 DIDs become normal catalog entries.

Real state verified in code:
- Discovery already exists and persists: on-device `CodeDiscoveryService` (SPEC 0028) stores `DiscoveredCode` (`kind: 'PID'|'DID'`, hex `id`, `ecuAddress`, `status`, `payloadLength`, `sampleBytes`, `nrc` — `packages/mobile/src/core/value_objects/discovered_code.ts:12-20`) in SQLite (`discovery_repository.ts`).
- But what is discovered **means nothing to the app**: `sensorNameForCode()` (`packages/mobile/src/lib/discovered_code_view.ts:10-14`) only resolves a name if the DID matches `SENSOR_CATALOG`, which has exactly 3 hardcoded entries (`packages/mobile/src/lib/sensor_catalog.ts:24-28`: IDE00193/IDE00201/IDE00202). A discovered standard PID (e.g. `0C` = RPM) is shown as "PID 0C" with no name, unit or formula. This is the "semantic mapping" that SPEC 0017 explicitly left deferred.
- The decoding formulas live in `packages/mobile/src/infrastructure/odx_formulas.json` (only the 3 HVAC DIDs; `LINEAR` scale/offset and `BITFIELD` bitPosition types, parsed by `odx_formula_strategies.ts`/`odx_translator.ts`).
- The presentation is also hardcoded to those 3 DIDs: `DISPLAY_META` and `DEFAULT_PINNED` in `packages/mobile/src/lib/sensor_display_catalog.ts:28-44`.

## Functional Requirements
- [x] FR1: New domain model `SensorDefinition` (value object or interface in `core/`): `{ kind: 'PID'|'DID', code: string (hex without prefix, same format as DiscoveredCode.id), name, unit, decode, category, min?, max?, vizKind, decimals, source: 'obd_standard'|'vag_curated' }`. `decode` covers at least: linear by bytes SAE J1979 style (`(A*256+B)/k + offset`, with expected byte count), linear scale/offset (compatible with the current ODX formulas) and bitfield. The Architect defines the exact shape reusing `odx_formula_strategies.ts` where it fits (OCP: new strategy for per-byte formulas, without rewriting the existing ones). ✅ Delivered: `sensor_definition.ts` interface with discriminated type `SensorDecodeSpec`.
- [x] FR2: Bundled standard OBD-II catalog (`obd_standard_catalog.json` or TS constant): the SAE J1979 Mode 01 PIDs with a known decoding formula and telemetry utility — at minimum: 04 (engine load), 05 (coolant temp.), 0A (fuel pressure), 0B (manifold pressure), 0C (RPM), 0D (speed), 0E (ignition advance), 0F (intake temp.), 10 (MAF), 11 (throttle position), 1F (time since start), 21 (distance with MIL), 2F (fuel level), 33 (barometric pressure), 42 (module voltage), 46 (ambient temp.), 5C (oil temp.), 5E (instantaneous consumption). Each entry with its exact formula from the standard. **The decoding examples in the contract must be computed programmatically, not by hand** (CLAUDE.md rule, SPEC 0017 case/`docs/LESSONS.md §14`). ✅ Delivered: 18 PIDs in `obd_standard_catalog.json`, BYTES_LINEAR formats, all verified programmatically (37 oracles in §5 of the contract).
- [x] FR3: Curated VAG catalog (`vag_did_catalog.json` or TS): seeded with the 3 HVAC DIDs migrated from `odx_formulas.json` (same scale/offset/ranges — IDE00193 0.5/bar/5-16, IDE00201 1/mA/0-300, IDE00202 bitfield), marked `source: 'vag_curated'`, `category: 'Climatización'` (HVAC). Structure prepared to grow (more VAG DIDs in future cycles) without changing code. ✅ Delivered: `vag_did_catalog.json` with 3 DIDs in normative order, odx_formulas.json (mobile) deleted as the single source of truth.
- [x] FR4: Pure identification layer: `identifyCodes(discovered: readonly DiscoveredCode[]): IdentifiedSensor[]` — for each code with `status === 'SUPPORTED'`: if it matches the catalog (by `kind`+`code`) it produces an identified entry (full definition); if it does not match, it produces an `unidentified` entry with technical label (existing `codeLabel()`), `payloadLength`/`sampleBytes` and no formula. Non-SUPPORTED codes produce no entry. Pure function with no IO (callers pass it the rows from `discovery_repository`). ✅ Delivered: `identify_codes.ts` pure function, injectable with an index for tests.
- [x] FR5: Backward compatibility of current consumers: `sensor_catalog.ts` (`SENSOR_CATALOG`/`DEFAULT_SENSOR`) and `sensor_display_catalog.ts` (`DISPLAY_META`/`getDisplayMeta`) become **derived** from the new curated VAG catalog (thin adapter or re-export), so that `SensorMenu`, `TelemetryAdvancedScreen` (`CATALOG_DIDS`, line 21), `DashboardScreen`, `useLiveReadings` and `sensorNameForCode` compile and their tests remain green **with no visible behavior change**. Replacing the UI with the catalog-driven view belongs to SPEC 0034, not this one. ✅ Delivered: both derived from `loadVagCatalog()`, identical shapes, 310→362 mobile tests (52 new in 4 suites), full suite green, 90.95% coverage.

## Non-Functional Requirements
- 100% offline and headless-testable: zero network, zero hardware, zero new dependencies.
- The standard catalog is versionable bundled data (adding a PID = adding an entry, without touching logic) — same OCP criterion as `odx_formulas.json`.
- The `code` formats must be identical to those produced by discovery (`DiscoveredCode.id`: uppercase hex without `0x` — PIDs 2 chars, DIDs 4 chars) so that the FR4 cross-reference is a direct lookup without scattered normalization.
- The read flow (`sensor_reader.ts`) and no screen are touched: this SPEC is domain+data.

## Acceptance Criteria
- [x] AC1: `identifyCodes()` with a simulated report containing PID `0C` SUPPORTED returns an identified entry with name "Régimen motor" (Engine speed) (or equivalent), unit rpm and a formula that decodes `[0x1A, 0xF8]` → 1726 rpm (value verified programmatically). ✅ Test: `identify_codes.test.ts` "AC1 (standard PID)" verifies both assertions; oracle verified in contract §5.
- [x] AC2: `identifyCodes()` with DID `0093` SUPPORTED returns the curated VAG entry equivalent to the current IDE00193 (name, bar, range 5-16). ✅ Test: `identify_codes.test.ts` "AC2 (VAG DID)" verifies the properties; `odxId`, `source`, `min/max` exact to the contract.
- [x] AC3: a SUPPORTED code that is in no catalog produces an `unidentified` entry with its technical label and sampleBytes, and a NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE code produces no entry. ✅ Test: `identify_codes.test.ts` "AC3 (unidentified)" with out-of-catalog and excluded-state cases; all pass.
- [x] AC4: correct decoding verified by test for EVERY PID of the standard catalog (data-driven table: input bytes → expected value, generated/verified programmatically). ✅ Test: `standard_pid_decode.test.ts` (39 cases: 37 bytes→value pairs + 2 derived); all against oracles verified in contract §5; exact `toBe()` (not `toBeCloseTo()`).
- [x] AC5: the entire existing mobile suite remains green without modifying any current test of `SensorMenu`/`TelemetryAdvancedScreen`/`DashboardScreen` (FR5) — the Architect's caller grep (rule §35/§36) lists the files that import `sensor_catalog`/`sensor_display_catalog` and the contract guarantees their shapes. ✅ Verification: 362→414 mobile tests (52 new, 4 new suites: `sensor_catalog_loader.test.ts`, `identify_codes.test.ts`, `standard_pid_decode.test.ts`, `odx_formula_strategies.test.ts`); 310 previous tests (SensorMenu, TelemetryAdvancedScreen, DashboardScreen, HomeScreen, DevicesScreen, SettingsScreen, etc.) all 100% green, zero failures, zero modifications.

## Architectural Constraints
- Clean Architecture: `SensorDefinition` and `identifyCodes` in `core/`/`lib/` (pure); the catalog JSONs in `infrastructure/` next to `odx_formulas.json`; zero React/RN imports in the domain layer.
- SOLID: new decoding strategy as an additional implementation of the existing pattern in `odx_formula_strategies.ts` (OCP), not a monolithic switch.
- Zero new npm dependencies.

## Affected Files (planned)
- `packages/mobile/src/core/value_objects/sensor_definition.ts` (NEW)
- `packages/mobile/src/infrastructure/obd_standard_catalog.json` + loader/validator (NEW)
- `packages/mobile/src/infrastructure/vag_did_catalog.json` (NEW — migrates the content of `odx_formulas.json`)
- `packages/mobile/src/lib/identify_codes.ts` (NEW — FR4)
- `packages/mobile/src/lib/sensor_catalog.ts`, `packages/mobile/src/lib/sensor_display_catalog.ts` (MODIFIED — now derive from the catalog, FR5)
- `packages/mobile/src/infrastructure/odx_formula_strategies.ts` (MODIFIED — per-byte strategy, if the Architect does not decide on a separate module)
- New tests for each module + data-driven AC4.

## Dependencies / order
- First of the redefinition series: 0032 (this) → 0033 (generalized live reading) → 0034 (catalog-driven UI + identity docs).
- Does not depend on hardware; does not touch the active SPECs 0011/0017/0024.

## Estimated Effort
- [X] M — pure domain+data with a lot of data-driven tables; expected agent wall-clock range 30-60 min (calibration `docs/LESSONS.md §2`; no IO or external uncertainty).

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective; what is in and what is deferred to 0033/0034 explicit) · Specificity 9 (`code` formats cited from the real VO, concrete list of PIDs, formulas referenced to the standard, exact files with lines) · Context 9 (dated user redefinition, real state of the code verified by reads, not assumed) · Actionability 9 (FR4 is a pure function with a clear contract; AC4 data-driven) · Scope 8 (contained M: no UI, no reading, no network). **Score ≈ 8.8/10 → PASSES.**

## Closure (2026-07-22)

Full /orchestrate-feature cycle: Architect + Tests + Dev + Review + Docs + Retrospective.

**Summary**: Bundled identification catalog of the OBD-II standard (18 SAE J1979 PIDs) + curated VAG base (3 HVAC DIDs migrated from `odx_formulas.json`) + the `identifyCodes()` cross-referencing layer. First of the product redefinition series (0032-0034): goal = diagnosis/telemetry of any vehicle, offline catalog identification with no external dependencies.

**Final figures**:
- Mobile: 414 tests / 51 suites, green (delta +52 tests in 4 new suites since SPEC 0031: 362→414).
- Mobile coverage: 90.95% statements (real jest --coverage, 2026-07-22).
- Backend: 715/715 (62 suites; 431 node/43 + 284 jsdom/19), unchanged since SPEC 0031.
- `tsc --noEmit` clean. Review APPROVED with ZERO findings.
- Production: 6 new files, 6 modified, 1 deleted (mobile odx_formulas.json).

**FR1-FR5 + AC1-AC5**: All `[x]` verified automatically (tests) or by Review (SOLID, types). No manual ACs.

**Documented risks of contract §10** (accepted): (1) VAG codes 0001/0002 come from SPEC 0003 mocks, pending confirmation with hardware; (2) Settings of DID 0093 are resolved in SPEC 0034 (user/UI side). Both deferred without blocking this SPEC.

## Retrospective

**Process outcome**: 100% headless cycle, green on the first try, zero deviations of Tests/Dev from the contract, Review APPROVED with zero findings. Full entry in `docs/RETROSPECTIVE.md` ("Feature 0032").

**What went well**:
- `docs/LESSONS.md §14` (programmatically verified oracles) applied at scale: 37 hex→result values (18 SAE J1979 PIDs, 24 vectors) verified by the Architect within its own turn, transcribed without recomputing by Tests, and independently re-derived by Review — the three layers matched 100%.
- `docs/LESSONS.md §37` (strict-TS test snippets) and `§35`/`§36` (grep the callers of a shared module before modifying it) applied from the start by the contract: zero `TS7006` errors, zero pre-existing tests broken by the redesign of `sensor_catalog.ts`/`sensor_display_catalog.ts`/`odx_formula_loader.ts`.
- 2nd datapoint of the "NEVER Fable" exception (Architect+Dev, requested by the user) on a SPEC with notably higher consumption than the 1st datapoint (SPEC 0031) — same clean result. See `docs/LESSONS.md §40`.

**What went wrong (minor)**: `specs.backlog_list` of `docs/PROJECT_METADATA.json` did not reflect SPECs 0033/0034, created by a previous `/spec-writer` session that does not sync that list when saving. Corrected by the orchestrator when preparing the Docs prompt. New evidence in `docs/LESSONS.md §42` (candidate for improvement of the `/spec-writer` skill itself, not a rule change of `/orchestrate-feature`).

**Workflow changes**: `docs/LESSONS.md §40` extended (2nd Fable datapoint) and `§42` new (`/spec-writer` metadata gap). No changes to CLAUDE.md this cycle — the living rules that applied were already in force and worked without adjustment.
