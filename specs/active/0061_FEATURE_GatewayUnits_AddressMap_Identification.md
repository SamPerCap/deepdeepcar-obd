# SPEC 0061 — Gateway-routed control units: address map, per-unit ELM327 addressing, presence and identification

Status: active (deterministic part done 2026-12-06; AC7/AC8 await the car) · Estimated effort: M (1-2 days) · Depends on: 0057 (per-ECU sessions, `CodeRef.ecu`, presence probe), P1-1 (ATH1 headers) · Research: `docs/research/2026-12-05_ecu_functions.md` §1, §3.3, §4.1 · Followed by: 0062 (non-engine DIDs), 0063 (per-unit fault memory)

## Objective

On the Seat Ibiza 6F only the engine (7E0) answers; 7E1-7E7 are silent because the other control units (cluster, gateway, HVAC, ABS, airbag...) sit behind the gateway J533 on other 11-bit IDs whose response is request + 0x6A, not + 8. Teach the app to address them, find out which are fitted on the car, and show what each one is. Read-only: nothing in this SPEC writes to any unit.

## Findings (sources in the research note)

1. VAG MQB address map (cross-confirmed by ODIS extract, openpilot #1238, MQB-sniffer captures, OBDb hdr/rax): 19 gateway 710/77A, 17 cluster 714/77E, 08 HVAC 746/7B0, 03 ABS 713/77D, 15 airbag 715/77F, 44 power steering 712/77C, 09 BCM 70E/778, 16 steering column 70C/776, 10 park assist 70A/774, 5F infotainment 773/7DD; 65 TPMS 70B/775 single source.
2. `core/constants/ecu_names.ts` knows 7E0..7E7 only and computes response = request + 8; `Elm327DeviceConnector.send(data, target)` (`infrastructure/ble/elm327_device_connector.ts`) picks the `target + 8` response and never sets a receive filter or flow control.
3. ELM327 datasheet: `AT CRA <id>` sets the receive filter; `AT FC SH <id>` / `AT FC SD 30 00 00` / `AT FC SM 1` set the ISO-TP flow control. The default FC ID for a 77E response is not documented, so multi-frame answers (F187/F189 strings, CALID) need FC mode 1 pointed at the request ID. Clone support of these commands is unknown for the Vgate iCar Pro.
4. MQB-sniffer shows plain `AT SH 714` + `22`/`19`/`10 03`/`3E` working through the gateway on a Golf 7 without any unlock. SFD (2020+) blocks only writes/tests.

## Requirements

- **RF1 Address map.** `core/constants/ecu_names.ts`: a table `VAG_UNITS` = `{ request, response, word, name }` for the units of Finding 1 (names in Spanish: «Pasarela», «Cuadro de instrumentos», «Climatización», «ABS/ESP», «Airbag», «Dirección asistida», «Electrónica central», «Columna de dirección», «Ayuda al aparcamiento», «Infotainment», «Presión de neumáticos»). `responseIdFor(request)` = table lookup, else +8 for 7E0..7E7, else null. `ecuName` accepts request or response ids of both families. 7E0..7E7 behaviour unchanged.
- **RF2 Adapter capability probe.** On connect (after the ELM327 init, before any UDS), send `AT CRA 7E8` and `AT FC SM 0` once; store `{ canFilter, canFlowControl }` from `OK` vs `?`/error on the connector. No effect on the existing init sequence otherwise; a failed probe never fails the connection.
- **RF3 Per-unit addressing.** `send/sendAll/sendAllEcu(data, target)` for a target outside 7E0..7E7: `AT SH <req>`, `AT CRA <resp>` (if `canFilter`), `AT FC SH <req>` + `AT FC SD 30 00 00` + `AT FC SM 1` (if `canFlowControl`); accept the response whose CAN-ID is `responseIdFor(target)`. Switching back to a 7Ex target or to functional 7DF restores `AT CRA` (no argument) and `AT FC SM 0`. AT commands are only re-sent when the active target changes (cache, like today's ATSH). If `canFilter` is false, non-7Ex targets are skipped with a typed `AdapterUnsupportedError` (no silent wrong data). Without `canFlowControl`, single-frame reads still work; a multi-frame first frame (`10 xx`) yields `AdapterUnsupportedError`.
- **RF4 Presence.** `DiscoveryOptions.ecuAddresses` default becomes 7E0..7E7 plus the request ids of `VAG_UNITS`. Presence probe unchanged (`3E 00`: positive or any NRC = present). Present non-7Ex units get a persisted report like the 7E1..7E7 case; this SPEC does **not** sweep their DID range (0062 decides what to read). The engine path is unchanged.
- **RF5 Identification card.** `application/services/unit_identification.ts:identifyUnit(ports, ecu)` reads `22 F187`, `F189`, `F191`, `F197`, `F19E` (each its own mutex op; NRC or timeout = field absent) and decodes ASCII (trim nulls/spaces). Engine card also adds mode 09 `04` (CALID), `06` (CVN, hex) and `0A` (ECU name) when `09 00` advertises them. Results persisted per `(vehicleId, ecu)` and shown in the Explorer per unit (name, part number, software version, system name). `F18C`, `F17C` are never read here.
- **RF6 Privacy.** `lib/trace_anonymizer.ts` and `infrastructure/ble/logging_byte_pipe.ts` treat `22F17C` (FAZIT) like `22F18C`: rx not logged/anonymized.
- **RF7 Simulator.** `SimulatedEcuPipe` scenario `vag_gateway`: answers `AT CRA`/`AT FC *` with `OK` (option `noFilter` answers `?`); units 710 and 714 present (`3E 00` → `7E 00` from 77A/77E), others NO DATA; 714 answers `22 F187` with a multi-frame response (needs FC: if the last `AT FC SM` was not 1 with `FC SH 714`, the simulator stops after the first frame, as a real bus would) and `22 F197` single frame.

## Out of scope

- Any write, coding, adaptation, routine, output test, SecurityAccess, programming session (research §3.4). The connector keeps its UDS whitelist; this SPEC adds no service id.
- Reading measured values from non-engine units (0062) and their fault memory (0063).
- 29-bit addressing (FC00/18DA..), KWP2000, CAN buses not routed by the gateway.
- Auto-detecting units outside the table (no blind sweep of 700-7FF).

## Acceptance criteria

- [x] AC1 `responseIdFor`/`ecuName` table test: every `VAG_UNITS` row, 7E0..7E7 (+8), unknown → null / «Centralita XXX».
- [x] AC2 Connector: target 714 emits `ATSH714`, `ATCRA77E`, `ATFCSH714`, `ATFCSD300000`, `ATFCSM1` once, picks the 77E response; back to 7E0/7DF restores `ATCRA` and `ATFCSM0`; repeated requests to the same target send no AT commands; no-target behaviour byte-identical (existing connector tests unchanged).
- [x] AC3 Capability probe: `?` to `AT CRA` → non-7Ex targets throw `AdapterUnsupportedError` and discovery skips them with a log line; connection still succeeds.
- [x] AC4 Discovery with `SIM:vag_gateway`: reports for 7E0, 710, 714 only; absent units cost one probe each.
- [x] AC5 Identification with the simulator: 714 card shows the F187 part number assembled from the multi-frame answer; with FC disabled the field is absent and the error is logged, nothing else breaks.
- [x] AC6 FAZIT/serial requests are not logged in clear (anonymizer table test).
- [ ] AC7 Real car: `AT CRA` / `AT FC SH` replies of the Vgate iCar Pro, and which units answer `3E 00` on the Ibiza — **manual user verification**.
- [ ] AC8 Real car: identification cards of the units found (at least gateway and cluster), including a multi-frame F187 — **manual user verification**.

## Scope reconciliation

Deterministic (headless, tests + simulator): RF1-RF7, AC1-AC6. Requires hardware (deferred to the user): AC7, AC8. If AC7 shows the adapter cannot filter, the SPEC still closes with 7Ex behaviour intact and the finding recorded; 0062/0063 then stay blocked.

**Implemented and tested headless (2026-12-06):**

- RF1 `core/constants/ecu_names.ts`: `VAG_UNITS`, `DIAGNOSTIC_ECU_ADDRESSES`, `isGatewayUnit`, `isEngineFamily`; `responseIdFor`/`ecuName` cover both families (AC1, the +0x6A rule checked programmatically).
- RF2 `Elm327DeviceConnector.probeCapabilities` / `capabilities()`. **Deviation:** the probe is lazy, once per connection right before the first request to a gateway unit, not at connect. Reason: AC2 asks for unchanged no-target behaviour and the existing connector tests script the exact connect sequence; a connection that only talks to 7Ex is now byte-identical to before (also replayed traces). After `AT CRA 7E8` the probe sends `AT CRA` so broadcast keeps hearing every ECU.
- RF3 `selectReceive` (ATCRA/ATFC per unit, cached, restored for 7Ex/7DF); `AdapterUnsupportedError` (`core/exceptions`) without a filter, and for a multi-frame first frame without flow control (not retried). An FC setup rejected at use time degrades the session to single-frame. The codec now keeps any 11-bit `7xx` response CAN-ID (`elm327_codec.ts:HEADER_FRAME`; before, 77E fell back to `ecu: null`).
- RF4 `DiscoveryOptions.ecuAddresses` = `DIAGNOSTIC_ECU_ADDRESSES`; `CodeDiscoveryService.discoverAll` persists a present unit's report without a DID sweep (previous codes kept) and skips `AdapterUnsupportedError` with a log line (AC3, AC4).
- RF5 `application/services/unit_identification.ts:identifyUnit` + `infrastructure/unit_identification_ports.ts` + `services/discovery_runner.ts:identifyFoundUnits` (after discovery, one mutex op per request) + migration v3 `unit_identifications` (`services/unit_identification_repository.ts`) + Explorer «Centralitas» (`components/UnitCardsSection.tsx`, `lib/unit_card_view.ts`). An empty report persists no rows, so the identification row is what records a unit's presence for the Explorer (AC5).
- RF6 `22F17C` added to `trace_anonymizer.ts:VIN_REQUESTS` and `logging_byte_pipe.ts:IDENTIFYING_TX` (AC6).
- RF7 `SimulatedEcuPipe` scenario `vag_gateway` (options `noFilter`, `noFlowControl`); the simulated adapter drops non-7Ex answers without `AT CRA`, and a unit's multi-frame stops after the first frame unless `AT FC SM 1` + `AT FC SH <req>` (`simulated_vag_gateway.test.ts`).

**Awaiting the real car / Vgate iCar Pro (manual user verification, not ticked):**

- AC7: replies of the adapter to `AT CRA 7E8` / `AT CRA` / `AT FC SM 0` / `AT FC SH 714` (look for the `adapter capabilities` log line after «Detectar sensores»), and which units answer `3E 00` on the Ibiza.
- AC8: identification cards in Sensores › «Centralitas» for the units found (at least gateway and cluster), including the multi-frame F187.
- Unverified assumption: the adapter's default receive filter drops 77E without `AT CRA` (modelled that way in the simulator).

Closing note: the connector's no-target path is unchanged; every gateway-unit capability degrades to a typed skip, so if the adapter cannot filter, discovery and the engine keep working and only the units are absent.

## Affected files (from `.claude/PROJECT_MAP.md`)

`core/constants/ecu_names.ts`, `infrastructure/ble/elm327_device_connector.ts`, `config/discovery_options.ts`, `application/services/code_discovery_service.ts`, `services/discovery_runner.ts`, new `application/services/unit_identification.ts`, `screens/ExplorerScreen.tsx` (+ `lib/explorer_view.ts`), `lib/trace_anonymizer.ts`, `infrastructure/ble/logging_byte_pipe.ts`, `infrastructure/simulation/simulated_ecu_pipe.ts`, `db/schema.ts` (identification table, migration), tests next to each.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 8 · Scope 7 (connector + identification + migration in one SPEC) → **8.4/10 PASS**
