# SPEC 0056 — Plain-Spanish meaning for every catalog sensor

**Status**: active · **Estimated Effort**: M (1 day) · **Origin**: improvement block D (the user cannot tell what a sensor is or what a normal value looks like).

## Problem
The bundled catalog only carries `name`, `category`, `unit`, `decode`, limits and a technical `thresholds.basis`. SAE names are in English inside a Spanish UI ("Long Term Fuel Trim Bank 2") and nothing says what a sensor is for or what is normal. While reviewing the 70 SAE entries, about 25 turned out to be mislabeled against SAE J1979 (wrong meaning and, for many, wrong decode), so accurate texts first need a corrected catalog (decision of the user, 2026-12-03: fix them in this PR).

## Scope
1. **Catalog correction (separate commit)**: names, units, decodes and categories of the mislabeled Mode 01 PIDs aligned with J1979; PID 20 (supported-PID bitmap) removed; optional `signed` flag on `BYTES_LINEAR` (PID 32, signed int16). One table-driven oracle test (`obd_standard_catalog.sae_oracle.test.ts`) replaces the per-PID tests of SPECs 0041-0043, which had enshrined the wrong decodes.
2. **Schema**: `name` = Spanish display name; required `nameEn` (SAE/English, for search) and `summary` (what it is and why it matters); optional `typical` (hand-written normal value, only for entries without thresholds).
3. **Generated normal range**: `lib/sensor_meaning.ts:normalRangeText` derives the plain-language normal range from `thresholds` (PID 42 from the chosen voltage profile); falls back to `typical`; otherwise nothing.
4. **Texts** for all 72 entries (69 SAE + 3 VAG), own wording, not alarmist.
5. **UI**: Spanish name everywhere (existing callers read `name`); summary + normal range on the Explorer detail card and the sensor modal of `TelemetryAdvancedScreen`; Explorer search matches Spanish and English names. Layout changes kept small (a later "Sensores" view redesign owns layout).

Out of scope: discovery, Explorer filters/counters/`deriveState` (parallel SPEC 0057).

## Acceptance criteria
- [x] Every Mode 01 PID decodes like the SAE J1979 formula on sample bytes (oracle test), and no supported-PID bitmap is listed as a sensor.
- [x] A catalog entry without `nameEn` or `summary` fails schema validation (test).
- [x] `normalRangeText` covers high-only, low-only, both sides, warn-only, voltage profile and no-threshold cases (tests).
- [x] Explorer search finds an entry by its Spanish and by its English name (test).
- [x] Explorer detail card and Live sensor modal show summary and normal range (render tests).
- [x] `.\scripts\check.ps1` green.
- [ ] **Manual user verification**: wording and look on the phone.
- [ ] **Manual user verification**: corrected values (O2 voltage, lambda, EGR, evap pressure) against the real car.

## Affected files
`packages/mobile/src/infrastructure/{obd_standard_catalog.json,vag_did_catalog.json,sensor_catalog_schema.ts,sensor_catalog_loader.ts,odx_formula_schema.ts,odx_formula_strategies.ts}`, `core/value_objects/sensor_definition.ts`, `lib/{sensor_meaning.ts,explorer_view.ts,sensor_display_catalog.ts,identify_codes.ts}`, `screens/{ExplorerScreen.tsx,TelemetryAdvancedScreen.tsx}`, tests next to them.

## Closing notes (2026-12-03)
Automated part done: 69 PIDs + 3 DIDs carry Spanish name, SAE name, summary, and a generated (from thresholds) or hand-written normal value where one exists; check.ps1 green (1778 tests, 90.7 % statements). The code review also found that the scanner reports base+0x20 as a supported code, so support bitmaps are now skipped in `identifyCodes`/`buildExplorerItems`. Stays in `active/` until the two manual verifications are done on the phone and the car.
