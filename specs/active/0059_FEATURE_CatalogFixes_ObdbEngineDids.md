# SPEC 0059 — Catalog fixes (throttle vs pedal) and OBDb engine DIDs

Status: active (headless done 2026-12-04; AC7/AC8 pending on the car) · Estimated effort: M (1-2 days) · Depends on: 0032 (bundled catalog), 0036 (raw DID read), 0057 (per-ECU discovery, `scanIds`) · Research: `docs/research/2026-12-04_sensor_sources.md`

## Objective

On the real car (Seat Ibiza 6F, bundles of 2026-12-02/03) two values looked wrong: "Posición del acelerador" at ~14 % without touching the pedal, and fuel at 55 % with the tank "almost full". Both are what the ECU sends (decoding matches SAE J1979). The problems are on our side: misleading names, a missing pedal PID, no "how much am I pressing" value, and no fuel reading in litres to compare against the dash. Fix the catalog and add the engine-ECU DIDs that OBDb has verified on a 2023 Ibiza 6F, so they are discovered and readable.

## Findings (verified 2026-12-04)

1. Formulas of all 69 PIDs in `obd_standard_catalog.json` match the OBDb SAEJ1979 signalset (differences are unit choices only).
2. Car bitmaps (0100/0120/0140/0160) advertise 0x30, 0x49, 0x4C, 0x56, which are not in the catalog (also 0x01, 0x03, 0x70: out of scope here).
3. 0x11, 0x45, 0x47, 0x48 are named "Posición (relativa/absoluta) del acelerador…": they are the throttle plate. Rest values on our car: 0x11 = 17.6 % engine off, 13.7-14.9 % at idle. OBDb 2023 Ibiza: pedal 0x49 at rest 14.1 %, pressed 72.9 %; 0x4A 13.7 % / 76.1 %.
4. Discovery sweeps DIDs 0x0000-0x00FF only (`config/discovery_options.ts`); on 7E0 every one but 0x00FF was rejected (NRC 0x31). The OBDb DIDs (0x10xx-0x24xx) were never probed.
5. A DID without `odxId` is already read raw (`services/sensor_reader.ts:readDidBytes`, mode `22`) and decoded from its catalog `decode`; `BYTES_LINEAR` supports 1-4 bytes, signed, mul/div/offset, enough for every DID below.

## Requirements

- **RF1 Throttle names.** In `obd_standard_catalog.json`: 0x11 «Apertura de la mariposa», 0x45 «Apertura relativa de la mariposa», 0x47/0x48 «Apertura de la mariposa B/C». `summary`/`typical` say plainly that it never reads 0 % (the plate stays slightly open and the sensor starts above 0 V) and that the pedal is a different sensor. 0x45 `typical` no longer promises «cerca de 0 %» (unverified on this car).
- **RF2 New standard PIDs.** Add 0x49 «Posición del pedal del acelerador» (A*100/255, %), 0x4C «Apertura de mariposa ordenada» (A*100/255, %), 0x30 «Arranques en caliente desde el borrado de averías» (A, count), 0x56 «Ajuste a largo plazo de la segunda sonda (banco 1)» (A*100/128-100, %). Spanish texts per SPEC 0056 style. 0x4A keeps its entry, renamed «… (señal E)».
- **RF3 Pedal travel.** `lib/pedal_travel.ts` (pure): `pedalTravel(rawPercent, calibration) → 0..100` = (raw − rest) / (full − rest) × 100, clamped. `calibration` learns `rest` as the minimum raw seen and `full` as the maximum, with defaults rest 14 %, full 80 % and the rule `full − rest ≥ 40` (until then the default full is used). Persisted per vehicle in `app_meta` (`pedal_calibration:<vehicleId>`), updated from live readings of 0x49 (fallback 0x4A). Shown as «Pisado: N %» under the 0x49/0x4A value (widget subtitle and detail card).
- **RF4 OBDb engine catalog.** New `infrastructure/obdb_did_catalog.json` + schema entry `source: 'obdb'` (kind DID, no `odxId`, `decode` required, field `obdbId`). File header carries attribution «Data: OBDb (github.com/OBDb/Seat-Ibiza), CC BY-SA 4.0». `catalogIndex()` includes it; codes must be unique across all three catalogs (loader test). Entries (engine 7E0 only):

  | DID | Name (es) | Decode |
  |---|---|---|
  | 24FC | Combustible en el depósito | 2 bytes /10, L |
  | 14B4 | Nivel de combustible (litros) | 2 bytes /100, L |
  | 102A / 102B | Tensión del sensor del pedal 1 / 2 | 2 bytes /5, mV |
  | 11BD | Temperatura del aceite | 2 bytes /10 −273.1, °C |
  | 11F0 | Presión de sobrealimentación real | 2 bytes /128, kPa (absolute) |
  | 14CB | Marcha engranada | 1 byte, 255 = sin dato |
  | 10E0 | Kilometraje (motor) | 4 bytes, km |
  | 1010 | Par motor | 2 bytes signed /10, Nm |
  | 1097 | Potencia del alternador | 2 bytes ×9.4247, W |

  Category, min/max, decimals and texts chosen per entry; no thresholds except oil temperature (warnHigh 130 °C, basis cited).
- **RF5 Discovery probes catalog DIDs.** `CodeDiscoveryService.discover` for the engine also calls `didScanner.scanIds` with every `obdb` + `vag_curated` DID code outside `didRange`, and merges the result into the same report (same classification and `mergeCodes`). Other ECUs unchanged. Progress counts include them.
- **RF6 Simulator.** `SimulatedEcuPipe` serves 24FC, 11BD, 14CB and 0x49 with the OBDb 2023 test responses (e.g. `62 24 FC 01 90` = 40 L, `62 11 BD 0E 00` = 85.3 °C, `62 14 CB 03` = gear 3); other new DIDs answer NRC 0x31.

## Out of scope

- ECUs outside 7E0-7E7 (cluster 714/77E, gateway 710/77A, HVAC 746/7B0, ABS 713/77D): response ID is not request+8, needs an address map. Follow-up SPEC (cluster fuel litres, odometer, battery SoC, outside temperature, wheel speeds).
- 0x01/0x03 bit fields (readiness lives in SPEC 0047), 0x70 multi-field boost (11F0 covers boost), splitting the bit-field PIDs 0x13/0x1D/0x41/0x4F into named flags.
- Comparing fuel % against tank capacity (needs a per-vehicle capacity); the user compares 2F against 24FC/14B4 by eye.
- Importing the rest of the OBDb signalset (~840 signals, most debug-only or other years).

## Acceptance criteria

- [x] AC1 Catalog: RF1 names/texts and RF2 entries load through the zod schema; SAE oracle test (`obd_standard_catalog.sae_oracle.test.ts`) covers 0x30, 0x49, 0x4C, 0x56 with values computed programmatically (§14).
- [x] AC2 `pedalTravel`: rest → 0, full → 100, below rest/above full clamped, defaults until the 40-point span is learned, calibration never shrinks; property test with fast-check.
- [x] AC3 `obdb_did_catalog.json` loads; decoding each DID with the OBDb 2023 test responses gives OBDb's expected values (table test, responses copied from `tests/test_cases/2023/commands/*.yaml`); codes unique across catalogs.
- [x] AC4 Discovery: the engine report contains the catalog DIDs outside the range with their probe status; other ECUs do not get them; existing discovery tests unchanged.
- [x] AC5 Simulator end to end: discovery finds 24FC/11BD/14CB as SUPPORTED, `readCode` returns 40 L / 85.3 °C / 3.
- [x] AC6 UI: 0x49 widget and detail card show «Pisado: N %»; renamed throttle entries render with their new names (pins keep working: keys `PID:11` etc. unchanged).
- [ ] AC7 Real car: which of the RF4 DIDs answer on this Ibiza, and whether 24FC/14B4 agree with 0x2F and with the dash gauge — **manual user verification**.
- [ ] AC8 Real car: «Pisado» reads ~0 % with the foot off and approaches 100 % at full throttle — **manual user verification**.

## Scope reconciliation

Deterministic (headless, tests + simulator): RF1-RF6, AC1-AC6. Requires hardware (deferred to the user): AC7, AC8.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 8 (RF3 UI placement left to the implementer) · Scope 7 (six requirements; RF3 can be split off if the session runs long) → **8.4/10 PASS**

## Affected files (expected)

`infrastructure/obd_standard_catalog.json`, `infrastructure/obdb_did_catalog.json` (new), `infrastructure/sensor_catalog_schema.ts`, `infrastructure/sensor_catalog_loader.ts`, `application/services/code_discovery_service.ts`, `lib/pedal_travel.ts` (new), pedal calibration repository (new, `services/`), widget/detail components that render 0x49, `infrastructure/simulation/simulated_ecu_pipe.ts`, and their tests. Grep every caller of `catalogIndex`/`loadVagCatalog` and tests with hardcoded catalog counts or names (§35, §45).

## Licensing

OBDb data is CC BY-SA 4.0. The app is personal/test use (user decision, 2026-12-04), so OBDb's request to contact them before shipping a product does not apply. Because this repository is public, the attribution line in RF4 is kept.

## Closing notes (2026-12-04, headless)

RF1-RF6 implemented; AC1-AC6 verified by tests (`obd_standard_catalog.sae_oracle.test.ts`, `obdb_did_catalog.test.ts` with OBDb's 2023 responses copied verbatim, `pedal_travel.test.ts` with fast-check, `pedal_calibration_store.test.ts`, `code_discovery_service.test.ts`, `simulated_obdb_dids.test.ts`, `TelemetryWidgetCard.test.tsx`, `ExplorerScreen.test.tsx`); AC7/AC8 stay open for the car. Deviations, all deliberate: PID 56 is named «Corrección de la sonda trasera aprendida (banco 1)» to match 55/57/58 (SPEC 0056 style) instead of the draft wording; oil temperature 11BD also gets dangerHigh 140 °C so it matches PID 5C exactly; the OBDb JSON is `{ attribution, entries }` (a JSON array cannot carry a header) and the schema rejects it without the attribution, which is also shown in the Sensores detail text; each pedal PID (49, 4A) keeps its own learned calibration under the one `pedal_calibration:<vehicleId>` key, since D and E rest at different raw values; with the default range 0x00-0xFF only the OBDb DIDs fall outside it (the VAG DIDs 0001/0002/0093 are inside), so the engine sweep grows by 10 requests; the simulator's pedal follows its throttle between OBDb's rest/pressed raws.
