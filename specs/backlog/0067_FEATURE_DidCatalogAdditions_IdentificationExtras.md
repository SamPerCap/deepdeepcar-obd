# SPEC 0067 — DID catalog additions captured on a 6F (engine, battery, HVAC, ABS, steering, BCM) + identification extras

Status: backlog · Estimated effort: M (1-2 days) · Depends on: 0062 (catalog keyed by `(kind, code, ecu)`, per-unit polling), 0066 (multi-signal entries, `byteOffset`/`BITFIELD.byteIndex`), 0061 (identification card) · Research: `docs/research/2026-12-06_max_coverage.md` §0, §2.1, §4, §5 · Sibling: 0065 (sweep)

## Objective

OBDb's 2023 Ibiza 6F capture answered many DIDs that neither our catalog nor SPEC 0062 includes: the rest of the 12 V battery monitor, HVAC flaps and vents, ABS brake pressure and indirect-TPMS history, steering angle and torque, the BCM washer heater, and engine mirrors that let the engine card cross-check mode 01. Add them, with OBDb formulas and attribution, so discovery probes them on the units 0061 finds; and complete each unit's identification card with the read-only identification DIDs VW_Flash documents (coding value, ODX version, programming counters). Read-only.

## Findings (sources in the research note)

1. OBDb `Seat-Ibiza/tests/test_cases/2023/command_support.yaml` (6F) supports, beyond 0062's list: 714 `2211`; 710 `2A00`, `2A0B`, `2A0E`, `2A0F`, `2A1C`, `2A61`; 746 `2604`, `2606`, `2607`, `260C`, `260D`, `2611`, `261E`-`2621`, `2622`, `2626`, `27C4`; 713 `1804`, `180C`, `180E`, `1810`, `1816`, `1821`, `18B6`; 712 `1805`, `1812`; 70E `1945`; 7E0 `F42F`, `F449`, `F44A`, `F442`, `1160`, `11BB`, `15B9`. Most non-engine reads were made with flow control (`fc=1`).
2. Formulas (OBDb signalset, CC BY-SA 4.0): e.g. 712 `1812` raw16/8 − 750 °, `1805` signed raw16·0.004395 + 0.06; 713 `1816` signed raw16 at byte 1 /100 bar, `1804` signed raw16 at bix 80 ·0.4375 °; 710 `2A61` two raw32/10 Ah (charge, discharge); 746 `27C4` A·0.576 − 38.8 °C; 713 `1821` = TPMS available flag + 8 odometers (raw32) + 8 per-tyre indicators. F4xx mirrors equal the mode 01 formulas.
3. Identification DIDs (VW_Flash `lib/constants.py`): F1A2 ODX version, F1A3 HW version, F1AD engine code letters, F1AA workshop system name, F1AB software block version, F17E production change number, F1F4 boot loader id, F1DF programming information, 0405 flash state, 0407/0408 programming attempts/successful, 0600 coding value, F186 active session. Identifying (never read): F18C, F17C; F15B/F1A5 contain workshop codes.
4. 0062 entries the 2023 6F rejected (714 `2206`/`2294`/`229A`, 746 `482B`) stay as 0062 defines them; this SPEC adds nothing the 6F rejected.

## Requirements

- **RF1 Entries.** `infrastructure/obdb_did_catalog.json` (attribution kept): every DID of Finding 1 with `ecu`, `capture: "6F"`, OBDb formula, Spanish `name`/`summary` (SPEC 0056 style). Multi-signal DIDs (`2A61`, `180C`, `180E`, `1816`, `1821`, `18B6`) use 0066 `signals`; bit flags use `BITFIELD` with `byteIndex`. Units in `ecu`: 714, 710, 746, 713, 712, 70E, 7E0. Mirrors F42F/F449/F44A/F442 have `summary` «Copia por UDS de …» and are not offered as separate pins when the PID is supported (identification picks the PID).
- **RF2 Discovery.** No new mechanism: 0062's per-unit catalog probe picks the new entries up; the engine path adds the 7E0 ones. Units absent cost nothing.
- **RF3 TPMS history card.** 713 `1821`: detail shows «Vigilancia de presión disponible», the last adaptation and last warning odometers (km) and per-tyre «aviso de pinchazo» flags; no pressures (indirect TPMS, research §4).
- **RF4 Identification extras.** `application/services/unit_identification.ts`: also read F1A2, F1A3, F1AA, F1AB, F17E, F1F4, F1DF, 0405, 0407, 0408, 0600 on every present unit and F1AD on 7E0 (each its own mutex op; NRC/timeout = absent). ASCII ones decoded as today; 0405/0407/0408 as numbers; 0600 shown as hex («Codificación: 0919001224…», read-only, no interpretation). Card shows them under «Más datos» (`MoreInfo`). F186 is read only in the developer log to confirm 10 03. Never F18C, F17C, F15B, F1A5 (privacy test extends the 0061 RF6 one).
- **RF5 Oracle tests.** Each RF1 entry decodes OBDb's 2023 test response to its expected value where a `commands/*.yaml` test exists; otherwise a programmatically built response (§14).
- **RF6 Simulator.** `vag_gateway` serves 712 `1812`, 713 `1816`, 710 `2A61`, 7E0 `F442` and identification `0600`/`F1A2` on 710.

## Out of scope

- DIDs only captured on siblings or rejected by the 6F (`295A`, `295B`, `028D`, 714 fuel DIDs beyond 0062): wait for the 0065 sweep.
- Interpreting coding bits (per part number, not public); writing coding (`2E`): forbidden.
- Thresholds/alerts on the new values.

## Acceptance criteria

- [ ] AC1 Catalog loads; every RF1 entry has `ecu`, `capture`, attribution; duplicates rejected (0062 triple rule).
- [ ] AC2 Oracle table per RF5, including multi-signal `2A61`, `1816`, `1821` and signed `1805`/`1804`.
- [ ] AC3 Discovery with the simulator probes the new DIDs only on present units (call log).
- [ ] AC4 Identification: extras read and shown; F18C/F17C/F15B/F1A5 never sent (call log); 0600 shown as hex.
- [ ] AC5 Mirror rule: with PID 2F supported, `F42F` is not offered as a separate pin.
- [ ] AC6 Real car: which RF1 DIDs answer per unit; identification extras per unit — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF6, AC1-AC5. Requires hardware (deferred to the user): AC6. Entries that do not answer on our car stay «No compatible», same as 0062.

## Affected files (from `.claude/PROJECT_MAP.md`)

`infrastructure/obdb_did_catalog.json`, `infrastructure/obdb_did_catalog.test.ts` (oracle), `infrastructure/sensor_catalog_loader.ts` (mirror rule), `application/services/unit_identification.ts`, `infrastructure/unit_identification_ports.ts`, `lib/unit_card_view.ts`, `components/UnitCardsSection.tsx`, `lib/trace_anonymizer.ts` / `infrastructure/ble/logging_byte_pipe.ts` (privacy list), `infrastructure/simulation/simulated_ecu_pipe.ts`, `docs/COVERAGE.md`, tests next to each.

Prompt-score (`/prompt-score`, 2026-12-06): Clarity 8 · Specificity 9 · Context 9 · Actionability 7 (blocked until 0062 and 0066 land) · Scope 7 (mostly catalog data + oracle tests + card fields) → **8.0/10 PASS**
