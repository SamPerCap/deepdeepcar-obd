# SPEC 0085 — Candidate formulas for VAG codes, each with a validation state

Status: active 2026-12-23 · Estimated effort: M (1-2 days) · Depends on: 0059, 0062 (OBDb catalogs), 0069 (trip files), 0083 (study trip)
Validation: self-scored with the prompt-score criteria, 8/10 (2026-12-23): clarity 2, specificity 2, context 2, actionability 1, scope 1.

## Objective

Block 2 of the improvement plan drawn up after studying Caruspex. The car answers 158 DIDs that no bundled catalog decodes and for which the signal sets of [OBDb](https://github.com/OBDb) (CC BY-SA 4.0) have a formula taken from other Volkswagen group cars. A formula from another car can be plain wrong here, so none is imported as a fact: each one gets a state, and only the ones that agree with a signal we already trust become sensors.

## States

| State | Condition | In the app |
|---|---|---|
| `confirmed` | Agrees with a known signal: at least 3 reads close in time, all within the tolerance, while the known signal moves by at least 3 tolerances. | A normal sensor. |
| `probable` | The formula fits the length of the answer and nothing contradicts it, but there is no such comparison. A constant, a zero, or a value merely inside its range stays here. | «(sin confirmar)» in Sensores; decoded value only on the detail screen, labelled. |
| `rejected` | Contradicts another signal, is impossible, needs another number of bytes, or its name belongs to another engine (cylinder 4, EA888, diesel, hybrid). | Raw bytes and the reason. Never a value. |

The answer must have exactly the bytes of the formula. A missing byte is never guessed, and a longer answer is not cut.

## Requirements

- **RF1 — Generator** (`scripts/vag_candidates.py build`): reads the pack, `docs/ecu_codes.json` (codes that answered, with their length) and the hand-made `scripts/vag_candidate_decisions.json`, and writes `packages/mobile/src/infrastructure/vag_candidate_catalog.json`. Same input, same bytes. It rejects length mismatches itself and stops when an answered code with a formula has no decision.
- **RF2 — Several formulas:** spellings of the same formula are merged. Among those that fit the length, the one most cars use wins; every exception is written in the decision. The reason is kept in `choice`.
- **RF3 — Evidence** (`scripts/vag_candidates.py verify --trip …`): repeats every comparison with the exported trips. The trips are not in the repository; the catalog only keeps the reference signal, the tolerance and the number of reads.
- **RF4 — Schema** (`vag_candidate_schema.ts`): the rules above are enforced when the app loads the file; a rejected entry cannot carry a decode.
- **RF5 — Confirmed:** part of `catalogIndex()` and probed by discovery, source `obdb_vag`.
- **RF6 — Probable and rejected:** `lib/explorer_view.ts` names and explains them; `SensorDetailInfo` shows «Interpretación sin confirmar». They stay unknown codes for trips and for the study trip.
- **RF7 — Attribution:** OBDb and CC BY-SA 4.0 in the data file and in the text of every entry shown.

## Result (generator run of 2026-12-23)

158 codes: **7 confirmed, 91 probable, 60 rejected.**

| Confirmed | Meaning | Compared with |
|---|---|---|
| 1124 | Camshaft speed | half of PID 0C |
| 1513 | Coolant temperature, with decimals | PID 05 |
| 159F | Fuel rail pressure (MPa; OBDb gives no unit) | PID 23 |
| 15B7 | Oil sump temperature | DID 11BD |
| 15C0 | Air temperature in the manifold | PID 0F |
| 714 220C | Outside temperature, second value of the cluster | 714 1014 |
| 714 22B8 | Odometer with decimals | 714 2203 |

Differences from the evidence this SPEC started with:

- **15D4 (lambda) is probable.** It stays close to PID 44, but PID 44 never moved from 1 in the compared reads, so the scale is not tested.
- **1511 (coolant, maximum) is probable.** It follows PID 05 but differs by up to 4 °C, up and down, at the same moment.
- **15C0, 714 220C and 714 22B8 are confirmed**; they were not on the list.
- **11F1 is rejected**: it gives shaft speeds far above the engine's, impossible in this gearbox. **1282** stays probable.
- **11AC and 11AD (air flow)** match, in kg/h, the air worked out from the fuel rate. That is a calculation, not a signal: probable, and the best ones to confirm next.
- **15B7** has a °F and a °C formula, 0.2 °C apart. The °C one is used.

Eight codes of unit 710 are announced by the car but were never read in a trip: seven are probable with no value seen, and 2A61 is rejected because its answer holds two values.

## Acceptance criteria

- [x] **AC1** The generator gives the same file twice, and `--check` fails if the file was edited by hand.
- [x] **AC2** Decoding: signed and unsigned, 1, 2 and 4 bytes; an answer with fewer or more bytes than the formula gives no value.
- [x] **AC3** The schema refuses a confirmed entry without enough evidence, a probable one whose length does not fit, and a rejected one with a decode.
- [x] **AC4** Only confirmed entries are in `catalogIndex()` and in what discovery probes.
- [x] **AC5** Sensores: a probable code says «(sin confirmar)»; a rejected one keeps its raw bytes and gives the reason.
- [x] **AC6** Detail: a probable code shows its value under «Interpretación sin confirmar»; a rejected one shows no value.
- [x] **AC7** Type-check, lint and mobile tests with the coverage threshold pass.
- [ ] **AC8 — manual user verification:** on the car, the seven confirmed sensors appear in Sensores with sensible values.
- [ ] **AC9 — manual user verification:** oil pressure (177D) rises with engine speed and falls when the oil gets hot.

## Out of scope

- Values inside a longer answer (714 22B0, 710 2A61): SPEC 0066 brings byte offsets.
- Formulas for the 1-byte answers where OBDb expects 2 bytes. Some would fit `A * 0.75 - 48`, but nobody has published that.
- Adding the states to `docs/ecu_codes.json`.
- The doubtful cabin temperature (746 2613).

## Closing notes

- Checks run on 2026-12-23: the generator twice with the same output, `--check` against an edited file, `verify` with the four exported trips (no complaint), `python scripts/test_vag_candidates.py`, type-check, lint and the mobile tests with coverage. Nothing was tried on the car, an emulator or an APK.
- The evidence is thin by nature: 3 to 6 reads per confirmed code. A study trip (SPEC 0083) would make it solid; `verify` then says how many reads there are, and `pairs` is updated by hand.
- To move a code to another state: edit its line in `scripts/vag_candidate_decisions.json` and run `build`. Never edit the generated file.
- Confirmed codes leave the study trip (they have a catalog entry) and are read in the medium tier of a normal trip, the odometer in the slow one.

## Closing notes for integration

The coordinating session applies these lines after merging.

- **`.claude/PROJECT_MAP.md`**, header: `SPEC 0085 (candidate VAG formulas with a state: 7 confirmed, 91 probable, 60 rejected; only confirmed ones are sensors)`.
- **`.claude/PROJECT_MAP.md`**, routing table: `| Candidate formulas of VAG DIDs (SPEC 0085): confirmed / probable / rejected | scripts/vag_candidate_decisions.json (edit here) → scripts/vag_candidates.py:build (needs the Caruspex obdb-packs.z) | generated infrastructure/vag_candidate_catalog.json; state rules in infrastructure/vag_candidate_schema.ts; infrastructure/vag_candidate_loader.ts:confirmedCandidates (→ catalogIndex, discovery), :loadVagCandidates (→ services/explorer_catalog.ts); core/value_objects/vag_candidate.ts:decodeCandidate; lib/vag_candidate_view.ts; evidence: scripts/vag_candidates.py verify --trip … | editing the generated file; showing a rejected formula as a value |`.
- **`.claude/PROJECT_MAP.md`**, decisions: `2026-12-23 SPEC 0085: a formula from another car is confirmed only against a moving known signal of this one (3 close reads, spread of 3 tolerances). Exact answer length, no guessed bytes.`
- **`docs/COVERAGE.md`**: 1124, 1513, 159F, 15B7, 15C0 (7E0), 220C and 22B8 (714) → `verified on car`; then `node scripts/coverage.js --write`. After that, `python scripts/ecu_dictionary.py` refreshes `docs/ecu_codes.*`; it does not read the candidate catalog yet.
- **`docs/index.html`**: a row for SPEC 0085 in the table of the OBDb catalog (parent SPEC 0062): «Fórmulas candidatas de VAG con estado: 7 confirmadas, 91 probables, 60 descartadas».
- **`docs/PROJECT_METADATA.json`**: one more SPEC in `active`; test counts from the merged run.
- **Merge risk:** hardcoded catalog sizes in `sensor_catalog_loader.test.ts` (123), `simulated_obdb_dids.test.ts` (18) and `obdb_unit_did_catalog.test.ts`.
