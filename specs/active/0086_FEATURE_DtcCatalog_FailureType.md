# SPEC 0086 — Offline fault-code catalog in Spanish and UDS failure type

Status: active 2026-12-23 · Estimated effort: M (one day) · Depends on: 0046 (DTC modes and own catalog), 0063 (per-unit fault memory)

## Objective

Block 3 of the improvement plan drawn up after studying the open source project Caruspex (MIT, https://github.com/SenseiIssei/Caruspex). Our catalog has 69 hand-written codes, so most codes show only «Sin descripción detallada en el catálogo». A UDS code also carries a third byte that says how the circuit fails, and the app shows it as two hex digits.

Unlike block 1, this block imports data from Caruspex (fault texts), with its licence notice.

## Requirements

- **RF1 — Generator** (`scripts/gen_dtc_catalog.py`, overrides in `scripts/dtc_es_overrides.json`): reads Caruspex's data files as text (never runs its code), composes the Spanish descriptions and writes `dtc_catalog_generic.json` and `dtc_catalog_vag.json`. Deterministic. It fails on a missing translation and on a lost or unfilled `%N` placeholder.
- **RF2 — Compact format, lazy load:** a table of shared phrases plus one text record per code. The two files are required on the first lookup, so app start does not parse them.
- **RF3 — Precedence and brand:** our 69 entries win, then the generic table, then the VAG table, which is used only when the VIN is from the Volkswagen group. The VIN is read (mode 09) only when a code needs it. No VIN, no VAG text.
- **RF4 — Source tier:** a code known from a single source shows «Descripción de una sola fuente: puede no ser exacta.»
- **RF5 — Failure type:** the third byte of a UDS code is shown in Spanish next to the code. An unlisted subtype falls back to its category, F0-FF is «específico del fabricante», 00 shows nothing.
- **RF6 — No invented text:** an unknown code keeps the current «Sin descripción detallada en el catálogo» (P/U) or «Consulta el código con un taller» (B/C). The app stays read only: no clearing of codes.

## Acceptance criteria

- [x] **AC1** Running the generator twice gives identical files.
- [x] **AC2** Every code of both tables composes to a Spanish text ending in a full stop, with no `%N`, no mojibake and no untranslated English or German words.
- [x] **AC3** An own entry wins over an imported one; a VAG code is described for a VAG VIN and not for another brand or without VIN.
- [x] **AC4** The VIN is not requested when no code needs it.
- [x] **AC5** Every failure type byte 00-FF decodes as RF5 says.
- [x] **AC6** Fault rows in «Salud», the unit detail and the history show the description, the failure type and the single-source note.
- [ ] **AC7 — manual user verification:** on the phone, a fault row reads well and is not cut off.
- [ ] **AC8 — manual user verification:** first fault read after app start has no visible pause from loading the tables.

## Data and licences

Source: Caruspex at commit ca268956, MIT, Copyright (c) 2026 SenseiIssei. The full notice is in the `license` field of both generated files, so it ships inside the app.

| Table | Stated source | Decision |
|---|---|---|
| Generic P composed codes | obdex (CC0) | imported |
| Generic written-out codes (P, C, B, U) | Caruspex's own compilation | imported, Spanish only |
| VAG composed rows | facts from NHTSA bulletins, own wording | imported |
| Rows with tier "unconfirmed" (no source for the meaning) | none | left out (41 VAG) |
| Causes and checks (`tools/dtc/details.py`) | — | out of scope |

Open point, not solved here: Caruspex's `docs/legal-review.md` notes that the question whether the English short fault names are acceptable is still open. The app ships only the Spanish texts.

## Counts (generator output)

| Table | Codes | P / C / B / U | Single source | Without note | Severity high / medium / low | Size |
|---|---|---|---|---|---|---|
| Generic | 9,364 | 7321 / 589 / 232 / 1222 | 5,927 | 3,437 | 21 / 8551 / 792 | 426,396 bytes |
| VAG | 627 | 184 / 97 / 229 / 117 | 478 | 149 | 0 / 359 / 268 | 37,033 bytes |

No code is in both tables.

Android JS bundle (`expo export`, Hermes bytecode), before and after: 3,031,212 and 3,657,096 bytes, **+625,884 bytes (+20.6 %)**, measured one wording fix (40 bytes of JSON) before the final files. The increase is larger than the JSON, probably because Hermes stores strings with accents in two bytes per character. Severity is Caruspex's, mapped Critical to high, High and Medium to medium, Low and Info to low.

## Spanish quality

The source translations are largely machine made. The generator fixes terms (centralita, sonda lambda, bank and sensor style, agreement) and replaces all the fault-phrase translations with hand-written ones. Review done by reading: all of about 4,100 distinct phrases once, **before** the correction rules; after the rules, a random sample of 70 changed phrases and targeted searches. The final composed texts (9,991) were not read in full: a random sample of 90 composed ones was read after the last rules. Single wording errors are likely. The failure type texts are ours and hand-written.

## Out of scope

- Causes and checks per code.
- Brand tables other than VAG.
- Re-describing codes already saved in the history.

## Closing notes for integration

Checks run: type-check, lint (`--max-warnings 0`), mobile tests with coverage: 228 suites, 3016 tests, all pass; statements 92 %, branches 87.4 %. Not run: APK build, emulator, phone, a real car.

For `.claude/PROJECT_MAP.md`:

- Routing: fault texts -> `infrastructure/dtc_catalog_loader.ts:describeDtc` (own, generic, then VAG); imported tables -> `infrastructure/dtc_imported_catalog.ts:findImportedDtc`; regenerate with `scripts/gen_dtc_catalog.py` (fix wording there or in `dtc_es_overrides.json`, never in the generated JSON).
- Routing: failure type -> `lib/failure_type.ts`; fault row text -> `lib/dtc_detail.ts:dtcDetailText`; brand from VIN -> `lib/vin_brand.ts`, `application/services/vin_reader.ts`.
- Forbidden zone (generated): `infrastructure/dtc_catalog_generic.json`, `dtc_catalog_vag.json`.
- Decision: VAG texts only with a Volkswagen group VIN; no VIN, no VAG text.

For `docs/index.html`: SPEC 0086 row, "about 10,000 fault codes in Spanish, offline, with the UDS failure type" (imported from Caruspex, MIT).

For `docs/COVERAGE.md` and `PROJECT_METADATA.json`: mobile tests and coverage must be re-measured after all blocks are merged; this branch alone has the figures above.
