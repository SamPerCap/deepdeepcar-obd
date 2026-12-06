# SPEC 0063 — Fault memory of every control unit (UDS 0x19) and on-board monitor results (mode 06)

Status: active (headless part done; AC6/AC7 pending on the car) · Estimated effort: M (2 days) · Depends on: 0061 (units present + per-unit addressing with flow control), 0046 (DTC report, catalog, freeze frame) · Research: `docs/research/2026-12-05_ecu_functions.md` §3.2, §4.2, §4.3

## Objective

Modes 03/07 only show the emissions faults the engine reports. A warning on the dash can come from the ABS, airbag, cluster or gateway, which keep their own fault memory and are invisible today. Read the fault memory of every unit found by 0061 with UDS ReadDTCInformation, and show the engine's own self-test results (mode 06) when the car supports them. Read-only: clearing faults stays forbidden.

## Findings (sources in the research note)

1. `19 02 <mask>` → `59 02 <availMask>` + 4 bytes per DTC (3-byte DTC + status byte); `19 04 <DTC> FF` → snapshot records (DID + data); `19 06 <DTC> FF` → extended data (on VAG: priority, frequency, mileage; layout unverified). A Golf 7 cluster answered `19 02 AE` through the gateway with a plain ELM327 (MQB-sniffer).
2. A 3-byte UDS DTC = 2-byte SAE-style code + failure-type byte; for P/C/B/U codes the first two bytes decode like mode 03 (inferred from OBD-on-UDS). VAG 5-digit numbers are lookup tables, not a formula.
3. `dtc_service.ts:readDtcReport` reads 03/07 on 7DF and freeze frame 02; `READ_ONLY_MODES` whitelists 01/02/03/07/09/0A; mode 04 is forbidden. `0A` on EU cars: NRC 0x11 on two non-VAG cars.
4. Mode 06: `06 00` bitmap, then 9-byte blocks MID/TID/UAS/value/min/max; misfire MIDs A2-A4 for a 3-cylinder; UAS table in python-OBD `UnitsAndScaling.py`. No public evidence that EA211 supports mode 06.

## Requirements

- **RF1 UDS DTC parser.** `core/value_objects/uds_dtc.ts:parseUdsDtcList(bytes)` for `59 02` (and `59 0A`): availability mask + N × (DTC3, status). `udsDtcCode(dtc3)` → SAE string from the first two bytes (same bit layout as mode 03) + failure-type byte as hex suffix («B1234-1B»). Status decoded to flags (testFailed, pending, confirmed, warningIndicatorRequested; bit names per ISO 14229, cited in the code comment).
- **RF2 Per-unit read.** `application/services/unit_dtc_service.ts:readUnitDtcs(ports, units)`: for each present unit (engine included), in the extended session already opened by `ensureSession`, send `19 02 FF`; NRC 0x11/0x12/0x31 = «la centralita no ofrece su memoria de averías» (not an error); multi-frame needs 0061 flow control, otherwise the unit is reported «respuesta demasiado larga para el adaptador». For each confirmed DTC, `19 06 <DTC> FF` raw bytes are kept (shown as hex in the detail, no interpretation). No `19 04` decoding in this SPEC (raw kept the same way).
- **RF3 Service whitelist.** The connector/UDS layer allows `19` with sub-functions `01`, `02`, `04`, `06`, `0A` only; any other `19 xx` and service `14` throw before reaching the bus (test). Mode 04 stays forbidden.
- **RF4 Report and UI.** `ReportedDtc` gains `source: 'obd' | 'uds'` and the unit name; `HealthScreen.tsx:DtcSection` groups by unit («Motor», «ABS/ESP», «Airbag», …) and shows «Sin averías» per unit that answered with none. Description: existing `describeDtc` for P/U codes; others show the code and «Consulta el código con un taller» (no invented texts). History (`saveDtcReadEvent`) stores the per-unit result.
- **RF5 Mode 06.** `application/services/monitor_results_service.ts:readMonitorResults`: `06 00` (and further bitmaps while bit 0x20 says so), then `06 <MID>` for each supported MID; parse 9-byte blocks; scale value/min/max via a `UAS` table (subset 0x01-0x41 and 0x81-0x9D; scale factors per SAE J1979, cross-checked against python-OBD's `UnitsAndScaling.py`; no code copied, the source cited in a comment); verdict pass/fail. MID names in Spanish for 01-10, 21-24, 35-3D, 41-50, A1-AD. Shown in «Salud del coche» as «Resultados de autodiagnóstico» (pass/fail + value vs limits), only if `06 00` answers.
- **RF6 Mode 0A.** Read in the same flow as 03/07; NRC 0x11 or NO DATA = silently absent.
- **RF7 Simulator.** `vag_gateway` scenario: 714 answers `19 02 FF` with two DTCs (one confirmed, multi-frame) and `19 06` raw; 710 answers `59 02 FF` with none; 7E0 answers `06 00` with MIDs 01, 21, A2-A4 and one failed test on A3.

## Out of scope

- Clearing DTCs (`14`, mode 04), resetting monitors, any routine or output test.
- Interpreting VAG extended/snapshot data (layout unverified; raw hex only) and VAG 5-digit fault numbers.
- Units that 0061 did not find; 29-bit units.

## Acceptance criteria

- [x] AC1 Parser table test: availability mask, 0/1/N DTCs, status flags, code strings computed programmatically (§14), truncated response rejected. — `uds_dtc.test.ts`
- [x] AC2 Whitelist: `19 02` passes, `19 05`, `14 FF FF FF` and mode `04` throw without a bus write. — `read_only_services.test.ts`, `elm327_device_connector.read_only.test.ts`
- [x] AC3 Per-unit read with the simulator: 714 two DTCs grouped under «Cuadro de instrumentos», 710 «Sin averías», a unit answering 0x11 shows the «no ofrece» text; history saves all three. — `simulated_unit_faults.test.ts`, `HealthScreen.test.tsx`, `history_timeline.test.ts`
- [x] AC4 Mode 06 parser: 9-byte blocks with min/max, UAS scaling for the subset, pass/fail; simulator shows the A3 failure. — `monitor_results.test.ts`, `monitor_results_service.test.ts`, `simulated_unit_faults.test.ts`
- [x] AC5 Mode 0A NRC 0x11 leaves the report unchanged. — `dtc_service.test.ts` (mode 0A), `simulated_unit_faults.test.ts`
- [ ] AC6 Real car: which units answer `19 02` and with what (compare with the dash warnings) — **manual user verification**.
- [ ] AC7 Real car: whether the engine answers `06 00` and which MIDs — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF7, AC1-AC5. Requires hardware (deferred to the user): AC6, AC7. If the car does not support mode 06, RF5 stays in the code but its section never shows.

Done 2026-12-06 (headless): RF1-RF7, AC1-AC5 verified by tests. Pending, **manual user verification** on the car: AC6 (which units answer `19 02 FF` and whether their codes match the dash warnings), AC7 (whether the engine answers `06 00` and which MIDs).

Deviations:
- 0x19 is sent in the default session (ISO 14229 allows it): no `ensureSession` per unit, no keep-alive timers, same as the 0062 unit DIDs.
- Present units = the identification cards SPEC 0061 stores; before the first discovery only the engine is read.
- An extra outcome `unreachable` («El adaptador no puede dirigirse a esta centralita») separates an adapter without `AT CRA` from a multi-frame answer without flow control (`too_long`).
- «Resultados de autodiagnóstico» is shown inside «Averías» (it comes from the same read), not in «Salud del coche».
- A permanent (0A) code missing from 03/07 is listed as stored with the «permanente» tag.
- The connector whitelist lives in `core/constants/read_only_services.ts` (called first in `sendAllEcu`); `dtc_service.ts:request` keeps its own mode check.

## Closing notes

Per-unit fault memory, mode 06 and mode 0A read-only behind a connector whitelist; check.ps1 green (174 suites, 2342 tests). Real-car answers (AC6/AC7) decide whether mode 06 stays visible.

## Affected files (from `.claude/PROJECT_MAP.md`)

New `core/value_objects/uds_dtc.ts`, `application/services/unit_dtc_service.ts`, `application/services/monitor_results_service.ts`; `application/services/dtc_service.ts` (`ReportedDtc`, mode 0A), `infrastructure/uds_handler.ts` / connector whitelist, `screens/HealthScreen.tsx:DtcSection`, `services/health_actions.ts:readDtcs`, `services/history_repository.ts:saveDtcReadEvent`, `lib/dtc_advice.ts`, `infrastructure/simulation/simulated_ecu_pipe.ts`, tests next to each.

Prompt-score: Clarity 9 · Specificity 8 · Context 8 · Actionability 8 · Scope 6 (two features; RF5 mode 06 can be split off if AC7 shows the car does not support it) → **7.8/10 PASS**
