# SPEC 0057 — Locked sensors visible, extended-session retry and multi-ECU discovery

Status: active (partial: AC9-AC10 pending manual verification on a real car) · Estimated effort: M (1-2 days) · Depends on: 0028 (on-device discovery), 0036 (raw DID read), P1-1 (headers/ATH1) · Block A of the "find and unlock sensors" plan (blocks B+C: unified «Sensores» view, later; block D: catalog meanings, parallel session)

## Objective

The user cannot tell which sensors are protected, and the app never tries to unlock them. Make protected DIDs visible as their own state, recover the ones that only need the extended diagnostic session, and discover DIDs on ECUs other than the engine.

## Findings (verified 2026-12-03)

1. `lib/explorer_view.ts:deriveState` maps every non-SUPPORTED status to `not_compatible`, including `LOCKED` (NRC 0x33, `uds_did_scanner.ts:classifyNrc`). Settings already labels it «Protegido».
2. The DID sweep (`UdsDidScanner.probe`) and the raw DID read (`sensor_reader.ts:readDidBytes` without `odxId`) send `22 hi lo` straight through `connector.send`: the extended session (`UDSHandler.ensureSession`) is only opened on the VAG `odxId` path. A DID that answers `7F 22 7F` (serviceNotSupportedInActiveSession) in the default session is never retried in `10 03`.
3. Discovery only targets `7E0` (`DEFAULT_ECU_ADDRESS` in the scanner, the service, the runner, Settings and the Explorer loader). The connector has a single physical header.

## Requirements

- **RF1 «Protegido» state.** `deriveState` returns `protected` for `LOCKED`, and for `NEGATIVE` with NRC 0x7F / 0x7E (needs another session) or 0x22 (conditions not met). `NOT_SUPPORTED`, `INCONCLUSIVE` and other NRCs stay `not_compatible`. New filter chip «Protegidos», new counter «Protegidos» (available = discovered − not compatible − protected). `supportExplanation(item)` gives plain Spanish per cause: not offered (0x31 / not supported), needs a special session (0x7F/0x7E), conditions not met (0x22), protected by security access (0x33), no answer (inconclusive), other rejection (generic + `nrcMessage`). Shown in the detail card under the state.
- **RF2 Per-ECU addressing in the connector.** `Elm327DeviceConnector.send/sendAll/sendAllEcu(data, target?)`: `target` overrides the physical header for non-functional services (UDS); OBD modes keep 7DF. With headers on, the response whose CAN-ID is `target + 8` is chosen; without headers, the first one. Default behaviour (no `target`) is byte-identical to today.
- **RF3 Session per ECU.** `services/ecu_sessions.ts:handlerFor(stack, ecu)`: `7E0` → `stack.handler`; other ECUs → a `UDSHandler` over a connector view targeting that ECU, keep-alive runner = the transport mutex with `alert` priority; `disposeEcuSessions(stack)` from the supervisor's link-lost path. Every raw DID read (`readCode`) first runs `ensureSession` on its ECU in its own mutex operation (same invariant the VAG path already has: 10 03 on the first DID, default session if rejected).
- **RF4 «Reintentar en sesión extendida».** `application/services/extended_session_retry.ts:retryInExtendedSession(ports, vehicleId)`: for each persisted ECU report with `LOCKED`/`NEGATIVE` DIDs, open the extended session (a fresh attempt even if an earlier one was rejected); if rejected, report `sessionRejected` for that ECU and skip it; otherwise re-probe each DID (one mutex operation per DID, never nested; TesterPresent keeps the session alive between operations) and merge (a DID that answers becomes `SUPPORTED`; never downgrades). Persists per ECU. `lib/extended_retry_view.ts:retrySummaryText` → Spanish summary («Se han desbloqueado 2 datos», «La centralita Cambio no acepta la sesión extendida», …). Wired in `services/extended_retry_runner.ts`; button in the Explorer, visible with a connection and at least one protected item, disabled while running or driving.
- **RF5 Multi-ECU discovery.** `DiscoveryOptions.ecuAddresses` (default `7E0`..`7E7`). The engine runs as today (PIDs + DID range). Each other ECU: presence probe `3E 00` (positive or any NRC = present; NO DATA / timeout = absent, skipped), then DID range sweep and its own persisted report (`(vehicleId, ecuAddress)`, the table already keys by ECU). `discovery_repository.ts:loadDiscoveryReports(vehicleId)` returns every ECU's report; the Explorer lists them all. Telemetry/identified catalog stay engine-only (block B+C).
- **RF6 ECU names.** `core/constants/ecu_names.ts:ecuName(address)`: request (7E0..7E7) or response (7E8..7EF) id → «Motor», «Cambio», otherwise «Centralita 7Ex». `dtc_service.ts:ecuLabel` delegates (DTC texts unchanged). Explorer rows and detail card show the name.
- **RF7 Keys.** Engine keys unchanged (`DID:0093`, so pins and favourites survive). Other ECUs: `DID:0030@7E1`; `parseRefString` accepts the optional `@ECU` suffix → `CodeRef.ecu`; `readCode` routes to that ECU. Catalog identification only applies to the engine (a DID number means something else on another ECU).
- **RF8 Simulator.** `SimulatedEcuPipe` keeps a session per ECU (reset on ATZ): engine DID `0010` answers `7F 22 7F` in the default session and a value in extended; DID `0020` always `7F 22 33`; with the `multi_ecu` scenario, the gearbox (7E1/7E9) answers `3E 00`, `10 03` and DID `0030`. Other headers (7E2..7E7) give NO DATA.

## Out of scope

- SecurityAccess (0x27) seed/key and any key brute force (ECU lockout risk, proprietary algorithms). LOCKED (0x33) DIDs stay protected; the explanation says so.
- Re-probing `NOT_SUPPORTED` (0x31) DIDs in the extended session (256 requests per ECU; a later option if real cars show it pays off).
- 29-bit addressing (18DA..), KWP2000 ECUs, ECUs outside 7E0..7E7.
- Pinning/telemetry of non-engine codes; the Explorer redesign (block B+C).
- Regenerating the replay demo trace (`DEMO_ADDRESS`): the simulator (`SIM:multi_ecu`) exercises the feature.

## Acceptance criteria

- [x] AC1 `deriveState`/`countItems`/`filterItems`: LOCKED and NEGATIVE 0x7F/0x7E/0x22 → `protected`; 0x31, other NRCs and inconclusive → `not_compatible`; protected filter and counter.
- [x] AC2 `supportExplanation` text per cause (table test).
- [x] AC3 Connector: `target` switches ATSH only for UDS services, restores per request as needed, picks the `target+8` response; no-target behaviour unchanged.
- [x] AC4 Retry service: promotes DIDs that answer, keeps the rest, reports a rejected session without probing, never downgrades, persists per ECU; one mutex operation per DID (no nesting).
- [x] AC5 Multi-ECU discovery: absent ECUs cost one probe and no report; present ones get their own report; engine unchanged.
- [x] AC6 `readCode` with `@7E1` sends to 7E1 (ATSH7E1) after `ensureSession` on that ECU; engine raw DIDs run `ensureSession` first.
- [x] AC7 Simulator end to end (`SIM:multi_ecu`): discovery finds `0010` NEGATIVE 0x7F and `0020` LOCKED on the engine and `0030` on the gearbox; the retry promotes `0010`, keeps `0020`; with `rejectExtendedSession` the summary says the session was rejected.
- [x] AC8 Explorer: «Protegidos» chip and counter, retry button visibility, ECU name in rows.
- [ ] AC9 Real car: which DIDs become available after the retry and whether other ECUs answer behind the Vgate — **manual user verification**.
- [ ] AC10 Real car: the ELM327 receive filter delivers 7E9.. responses after `ATSH7E1` — **manual user verification** (unverified assumption).

## Scope reconciliation

Deterministic (implemented headless, tests + simulator): RF1-RF8. Requires hardware (deferred to the user): AC9, AC10.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 8 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-12-03)

Implemented headless and exercised end to end in the simulator (`simulated_locked_sensors.test.ts`). The protected predicate lives in `core/value_objects/discovered_code.ts:isProtectedSupport` so the Explorer and the retry agree; NEGATIVE with other NRCs is shown as «No compatible» and is not re-probed. Non-engine ECU sessions are disposed when the Explorer unmounts and when the session ends. Settings adds one line for the other ECUs' sensors. Real car (AC9, AC10) is a manual user step.
