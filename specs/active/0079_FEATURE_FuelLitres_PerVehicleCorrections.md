# SPEC 0079 — Fuel level in litres and per-vehicle sensor corrections

Status: active 2026-12-10 (implemented; AC7 pending: manual verification on the phone) · Estimated effort: S (half a day) · Depends on: 0062 (fuel cross-check), 0058 (quick-access presets), 0068 (display catalog)

## Objective

Trip file `ddc-trip-2` (2026-12-09), taken with a freshly filled tank, shows the engine ECU's two fuel readings disagree:

| Reading | 2026-12-08 (reserve) | 2026-12-09 (full) |
|---|---|---|
| PID 2F, fuel tank level (%) | 21.6 % | 66.7 % (raw 170) |
| DID 14B4, fuel level (L) | 13 L | 40.00 L |

The ratio is constant (13 / 0.216 ≈ 60, 40 / 0.667 = 60): the ECU scales PID 2F against about 60 L, while the Ibiza 6F tank holds 40 L. The app shows PID 2F as is, so a full tank reads 66.7 % and the catalog's reserve thresholds (warn below 12 %) fire about 7 L too late.

The user asked for two things: show the fuel level in litres, and allow a small per-sensor correction when a car sends a value on the wrong scale, without hiding what the car really sent.

## Design decisions

- **Litres are a reading, not a calculation.** Where the app picks "the fuel level" (the «Consumo» preset), it uses DID 14B4 when the car offers it, and PID 2F otherwise. No percent is derived from litres.
- **Corrections live in a bundled, versioned file**, `infrastructure/sensor_corrections.json`, validated with zod at load time like the catalogs. Each entry has `vehicleId`, `ref` (catalog key), `mul`, `add`, optional `min`/`max` clamps, a Spanish `reason` shown to the user, and `evidence` (where the numbers come from). They are not editable in the app for now, so each one stays reviewed and covered by a test.
- **One application point.** The correction is applied right after the catalog decode in `services/sensor_reader.ts` (`fetched` and `decodePidData`). Everything downstream (live tiles, detail, traffic light, alerts, history) sees the same corrected value. Trip files keep raw bytes and are not affected.
- **The original value is never lost.** The reading DTO gains `originalValue` (the decoded value before the correction), present only on corrected readings. The sensor detail shows both.

## Requirements

- **RF1 — Correction model** (`core/value_objects/sensor_correction.ts`): `SensorCorrection` type and pure `applyCorrection(value, correction)` = `value * mul + add`, clamped to `[min, max]` when given.
- **RF2 — Corrections file and loader** (`infrastructure/sensor_corrections.json` + `infrastructure/sensor_corrections.ts`): zod schema (finite `mul` ≠ 0, finite `add`, `min` < `max` when both given, non-empty `reason` and `evidence`, unique `vehicleId`+`ref`). `correctionFor(ref, vehicleId = LOCAL_VEHICLE_ID)` returns the entry or null. An invalid file logs the zod error and yields no corrections (the app never breaks for it).
- **RF3 — First entry:** `seat-ibiza-6f`, `PID:2F`, `mul` 1.5, `add` 0, `max` 100, reason «La centralita calcula el porcentaje sobre unos 60 L; el depósito del Ibiza 6F es de 40 L.», evidence citing both trips.
- **RF4 — Reader:** `fetched` and `decodePidData` apply the correction for the decoded key. The DTO carries the corrected `value`, `originalValue`, and `withinRange` recomputed against the catalog range. Raw (uncatalogued) readings are never corrected.
- **RF5 — Detail** (`components/SensorDetailInfo.tsx`): when the sensor has a correction, a field «Corrección» shows the reason and the formula («× 1,5 · máx. 100»). When the current reading is corrected, a line «Valor original del coche: 67 %» appears (catalog decimals).
- **RF6 — Litres where the fuel level is picked** (`lib/fuel_crosscheck.ts:preferFuelLitres`): replaces `PID:2F` with `DID:14B4` in a ref list when the car offers 14B4, without duplicates. Used by `lib/quick_access.ts:presetRefs` (preset «Consumo»). The PID 2F detail shows the litres as a companion line «En litros: 40,0 L» (the 14B4 ↔ cluster 2206 cross-check is unchanged).

## Out of scope

- Editing corrections from Ajustes.
- Corrections in trip-file exports (signals keep the catalog `decode`; noted as a possible follow-up).
- Reading the instrument cluster's fuel (714) before that unit is detected.

## Acceptance criteria

1. [x] **AC1** `applyCorrection`: scale, offset, clamps; oracles computed in the test (§14).
2. [x] **AC2** Loader: the bundled file validates; `correctionFor('PID:2F')` returns the Ibiza entry; other refs and other vehicles return null; an invalid file yields no corrections and one zod log.
3. [x] **AC3** Reader: a PID 2F answer with raw 170 reads 100 % with `originalValue` 66.67; raw 55 reads 32.35 % with `originalValue` 21.57; a PID without correction has no `originalValue`; `decodePidData` applies it too.
4. [x] **AC4** Detail: «Corrección» field and «Valor original del coche» line shown for PID 2F; absent for an uncorrected sensor. PID 2F shows «En litros: …» from the companion.
5. [x] **AC5** `preferFuelLitres` / `presetRefs('consumption')`: 2F replaced by 14B4 when the car has 14B4; unchanged without it; no duplicates.
6. [x] **AC6** Type-check, lint and the full mobile test run green.
7. [ ] **AC7 — manual user verification:** on the phone, with a known tank level, the «Consumo» preset shows litres and the PID 2F detail shows the corrected percent with the original value.

## Affected files

- New: `core/value_objects/sensor_correction.ts` (+ test), `infrastructure/sensor_corrections.json`, `infrastructure/sensor_corrections.ts` (+ test).
- Changed: `packages/shared/src/dto.ts` (`originalValue`), `services/sensor_reader.ts` (+ test), `lib/fuel_crosscheck.ts` (+ test), `lib/quick_access.ts` (+ test), `components/SensorDetailInfo.tsx` (+ test), `screens/DashboardScreen.tsx` (companion for PID 2F, through `fuelCompanion`).
- Docs: `.claude/PROJECT_MAP.md`, `docs/index.html` (row in the 0062 table).

## Scope reconciliation (§8)

Deterministic and implemented headless: RF1-RF6, AC1-AC6. AC7 needs the phone and the car; the SPEC stays in `active/` until it is confirmed.

## Closing notes

Implemented 2026-12-10. `npm run type-check` and `npm run lint` passed; the full mobile Jest run gave 221 suites and 2,882 tests green, with 91.65 % statements and 86.65 % branches. The catalog translator rounds to the catalog's decimals before the correction, so a corrected value can differ from the exact one by up to 0.1 × `mul` (tests use 0.1 oracles). The original value in the detail uses the catalog decimals (PID 2F: «67 %»). Possible follow-ups: carry corrections in the trip export, and edit them from Ajustes.
