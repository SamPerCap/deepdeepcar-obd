# SPEC 0062 — Non-engine DID catalog and telemetry (cluster, gateway battery, HVAC, ABS, airbag) + engine oil level

Status: active (headless done 2026-12-06; AC6/AC7 pending on the car) · Estimated effort: M (1-2 days) · Depends on: 0061 (address map, per-unit addressing; blocked if the adapter cannot filter), 0059 (OBDb catalog pattern, `scanIds`) · Research: `docs/research/2026-12-05_ecu_functions.md` §2

## Objective

Give the passenger the values the engine ECU does not have — outside and cabin temperature, odometer, 12 V battery, A/C, wheel speeds, airbag crash counters — and fuel litres from the cluster to compare with the dash. Read them from the unit that owns them, with the formulas OBDb publishes, discover which ones this car answers, and let them be pinned like any engine sensor.

## Findings (sources in the research note)

1. OBDb Seat-Ibiza (CC BY-SA 4.0) defines DIDs on 714/77E, 710/77A, 746/7B0, 713/77D, 715/77F, 712/77C. Captured on a 6F (2023-2025): 714 `2203` odometer, `202F` oil temp, `1014` ambient temp, `224B` oil wear, `2211`; 710 `2A0A` battery temp; 715 `2353-2357` crash counters; 7E0 `11BA`/`11BB`/`15A4`/`15B9` oil level, `113F` fuel rate, `1160` odometer HR. Everything else is defined (often in 5-6 MQB sibling sets with the same formula) but never captured.
2. Cluster fuel: `2206` (litres) has one MQB-A0 capture (Polo AW 2018); `229A`, `2294` (range), `2299` only 6J-era captures.
3. The old `vag_did_catalog.json` A/C DIDs 0093/0001/0002 exist in no OBDb VAG set and the engine rejects them (0x31); the MQB A/C values are on 746 (`2605` pressure, `2603` compressor speed, `2612` after-evaporator temp, `482B` clutch).
4. Invariant today (`.claude/PROJECT_MAP.md` §Invariants, SPEC 0057): codes of non-engine ECUs are never identified with the catalog nor polled as telemetry, because a DID number means something else on another unit.

## Requirements

- **RF1 Catalog per unit.** Catalog entries gain an optional `ecu` (request id, default `7E0`). Catalog identity becomes `(kind, code, ecu)`; the loader rejects duplicates of that triple. Keys: engine unchanged (`DID:11BD`), other units `DID:2203@714` (existing `parseRefString` suffix). The invariant of Finding 4 becomes: a non-engine code is identified only by an entry whose `ecu` matches.
- **RF2 New OBDb entries** in `infrastructure/obdb_did_catalog.json` (attribution header kept), each with `capture: "6F" | "6J" | "none"` taken from the research note:
  - 714: `2203` Kilometraje (cuadro), `202F` Temperatura del aceite (cuadro), `1014` Temperatura exterior, `224B` Desgaste térmico del aceite, `2206` Combustible (cuadro), `2294` Autonomía, `229A` Combustible restante.
  - 710: `2A0A` Temperatura de la batería, `2A07` Tensión de la batería, `2A09` Corriente de la batería (signed), `2A0C` Carga de la batería, `2A10` Tensión en reposo.
  - 746: `2609` Temperatura exterior (climatizador), `2613` Temperatura del habitáculo, `2605` Presión del refrigerante, `2603` Régimen del compresor, `2612` Temperatura tras el evaporador, `482B` Embrague del compresor.
  - 713: `1800`-`1803` Velocidad de rueda DI/DD/TI/TD.
  - 715: `2353`-`2357` Choques registrados (frontal, conductor, acompañante, trasero, vuelco).
  - 7E0: `11BA` Nivel de aceite, `15A4` Nivel de aceite (estático), `113F` Consumo instantáneo (L/h).
  Formulas exactly as OBDb (research §2); `BYTES_LINEAR` (signed, mul/div/offset) covers all; bit offsets (`bix`) only where the table says so. Spanish `name`/`summary` per SPEC 0056 style; entries with `capture: "none"` or `"6J"` say in `summary` «Dato sin confirmar en este modelo».
- **RF3 Old A/C entries.** `vag_did_catalog.json` 0093/0001/0002: removed from the engine discovery list (`engineCatalogDids`) and marked `deprecated` with a note pointing to 746 (keys kept loadable so old pins do not crash; they show as «No compatible»).
- **RF4 Discovery.** For each present non-7Ex unit (0061), `scanIds` probes only the catalog DIDs whose `ecu` is that unit; no range sweep. Engine path additionally probes the new 7E0 entries. Results merged per unit report (`mergeCodes`, never downgrades).
- **RF5 Telemetry.** Supported non-engine catalog codes can be pinned and polled. Polling groups requests per unit to avoid switching headers on every read (one target switch per unit per cycle); non-engine codes poll at most every 2 s (`NON_ENGINE_POLL_MS`). The «Sensores» view shows the unit name next to the sensor.
- **RF6 Derived checks.** Detail card of `2206@714` and `14B4` shows both values side by side when both are supported («Motor: 21,4 L · Cuadro: 22 L»). No other derived values.
- **RF7 Simulator.** `vag_gateway` scenario (0061) serves 714 `2203`, `1014`, `202F`, 710 `2A0A`, 746 `2609`, 715 `2353` with OBDb test responses where a capture exists (computed values in the test, §14), NRC 0x31 for the rest.

## Out of scope

- Service interval (days/km): not a readable DID in any source; VCDS shows it as cluster adaptation channels (write territory).
- Tyre pressures (indirect TPMS on this car; 713 `1821` is status bits only), steering 712, BCM, camera, park assist.
- Alerts/thresholds on the new values beyond oil temperature on the cluster (reuse 11BD limits).
- Any write, routine or output test.

## Acceptance criteria

- [x] AC1 Loader: triple uniqueness; `DID:2203@714` identifies the cluster entry, `DID:2203` (engine) does not; existing keys unchanged.
- [x] AC2 Decode table test: each RF2 entry with a capture decodes the OBDb test response to OBDb's expected value; uncaptured entries decode a programmatically built response (§14).
- [x] AC3 Discovery: present units get only their own catalog DIDs probed; absent units cost nothing beyond the 0061 presence probe; 0093/0001/0002 are no longer probed on 7E0.
- [x] AC4 Polling: a dashboard with two 714 codes and one 7E0 code produces one target switch per unit per cycle (connector call log), and 714 codes are not read faster than `NON_ENGINE_POLL_MS`.
- [x] AC5 Simulator end to end: discovery + pin + live read of `1014@714` and `2A0A@710`.
- [ ] AC6 Real car: which RF2 DIDs answer on this Ibiza, and whether `1014@714`, `2609@746` agree with the dash outside temperature — **manual user verification**.
- [ ] AC7 Real car: `2206@714` vs `14B4` vs the fuel gauge after a full tank — **manual user verification**.

## Scope reconciliation

Deterministic (headless), done 2026-12-06: RF1-RF7, AC1-AC5. Requires hardware (deferred to the user, **manual user verification**): AC6, AC7. Entries that do not answer on the car stay in the catalog («No compatible») until a later clean-up.

Deviations and decisions:
- `capture` comes from the OBDb test files themselves, not only the research note: OBDb also has 2023 (6F) captures for 710 `2A07/2A09/2A0C/2A10`, 713 `1800-1803` and 746 `2603/2605/2609/2612/2613` (`fc=1` files the note had not listed), so those are `6F`. Only `2206`, `2294`, `229A` (6J) and `482B` (none) carry «Dato sin confirmar en este modelo»; the schema enforces it.
- Wheel speeds are named «Velocidad de rueda delantera izquierda/…» (plain Spanish) instead of the SPEC's DI/DD/TI/TD shorthand. Crash counters get a new category «Seguridad».
- `482B` is a raw `estado` value (meaning undocumented), not a boolean.
- Gateway units are read in their default session (no `10 03`, no per-unit keep-alive), as OBDb reads them; a unit going NO DATA fails that read only (the session-wide «ECU silent» pause stays engine-only); a unit answer the adapter cannot carry (multi-frame without flow control) is flagged unsupported for the connection.
- Polling groups by target header (7DF PIDs, 7E0 DIDs, each unit) in `lib/poll_plan.ts`, used by both `useLiveReadings` and the Explorer.
- The simulator also serves 746 and 715 (so SPEC 0061's AC4 expectation now lists 7E0, 710, 714, 746, 715).

Closing notes: catalog identity is `(kind, code, ecu)` through `catalogKey`; engine keys are unchanged, so pins and favourites survive. 30 new OBDb entries (7 cluster, 5 gateway, 6 HVAC, 4 ABS, 5 airbag, 3 engine), decoded against OBDb's captures and, for every entry, against OBDb's `fmt` on generated raws.

## Affected files (from `.claude/PROJECT_MAP.md`)

`infrastructure/obdb_did_catalog.json`, `infrastructure/vag_did_catalog.json`, `infrastructure/sensor_catalog_schema.ts`, `infrastructure/sensor_catalog_loader.ts` (`catalogIndex`, `engineCatalogDids` → per-unit), `application/services/code_discovery_service.ts`, `services/sensor_reader.ts` (identification by ecu), `hooks/useLiveReadings.ts` (grouping per unit), `hooks/useIdentifiedCatalog.ts`, Sensores view, `infrastructure/simulation/simulated_ecu_pipe.ts`, tests next to each. Callers of `catalogIndex` and `engineCatalogDids` must be grepped (§35).

Prompt-score: Clarity 8 · Specificity 9 · Context 9 · Actionability 8 · Scope 6 (catalog identity change + per-unit polling; split RF5 telemetry into its own SPEC if it grows) → **8.0/10 PASS**
