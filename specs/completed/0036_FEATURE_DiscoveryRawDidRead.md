# SPEC: DID discovery reads raw (direct UDS 0x22), without the semantic codec

## Objective
Make the discovery DID sweep (`UdsDidScanner`) read each numeric DID by sending `22 XX XX` raw with the 2 bytes of the DID itself, instead of going through the semantic `MapDidCodec` (which only knows 3 DIDs), so that auto-discovery works against real hardware without aborting.

## Problem/Context
Bug found testing the APK against real hardware (Vgate iCar Pro BLE + car, 2026-07-26): when starting discovery, it aborts with **`No UDS byte mapping registered for DID "IDE0000"`**.

Root cause verified in code:
- `UdsDidScanner.probe()` (`packages/mobile/src/infrastructure/uds_did_scanner.ts:50-52`) formats each numeric DID `n` as `IDE${hex4}` (`IDE0000`, `IDE0001`...) and reads it with `this.protocol.readDataByIdentifier('IDE0000')`.
- That path goes through `UDSHandler.readDataByIdentifier` -> `MapDidCodec.encode()` (`packages/mobile/src/infrastructure/did_codec.ts:5-11, 20-27`), which **only maps 3 DIDs** (`IDE00193/201/202`) and throws `UnknownDidError` for any other.
- The `catch` of `probe()` (`uds_did_scanner.ts:61-67`) only catches `UDSNegativeResponseError` and `TimeoutError`, so `UnknownDidError` **propagates and brings down THE WHOLE discovery on the first DID (0x0000)**.

The file's own comment (`uds_did_scanner.ts:22-28`) already documented this as a "real-hardware gap deferred to RF-HW": sweeping arbitrary numeric DIDs needs a "numeric-passthrough codec / raw-read capability". That capability **already exists** since SPEC 0033: `raw_read_codec.ts` exposes `buildUdsReadRequest(hi, lo)` and `parseUdsReadResponse(resp, hi, lo)`, and `sensor_reader.readCode` already reads raw DIDs via `session.connector.send(buildUdsReadRequest(hi, lo))` (`sensor_reader.ts:116`). The PID scanner (`obd_pid_scanner.ts`, Mode 01) already operates raw over the connector and is NOT affected.

## Functional Requirements
- [x] RF1: `UdsDidScanner` reads each numeric DID raw: it builds the request with `buildUdsReadRequest(hi, lo)` (the 2 bytes of the DID = `hi = n >> 8`, `lo = n & 0xFF`) and sends it through the connector (`IDeviceConnector.send`), reusing `raw_read_codec` (0033). It NO LONGER calls `readDataByIdentifier('IDE####')` nor goes through `MapDidCodec`. **Done.**
- [x] RF2: The scanner now depends on the **connector** (raw `send`) instead of (or in addition to) `IProtocolHandler`, just as `ObdPidScanner` already receives `session.connector`. The Architect decides the exact signature (inject the connector, or a raw read function), keeping it testable with a double. **Done**: constructor `UdsDidScanner(connector: IDeviceConnector)`; interface `IUdsDidScanner` (only `scanRange`) unchanged.
- [x] RF3: The response is interpreted with `parseUdsReadResponse(resp, hi, lo)`: service echo `0x62` + correct DID -> `SUPPORTED` with `payloadLength`/`sampleBytes` of the data; negative response `7F 22 <NRC>` -> still classified by NRC exactly as today (`0x31`->`NOT_SUPPORTED`, `0x33`->`LOCKED`, rest->`NEGATIVE`); timeout -> `INCONCLUSIVE`. The Architect verifies that the raw path **surfaces the negative response as `UDSNegativeResponseError`** (or the error `classifyNrc` expects) so the classification does not break. **Done** (`parseUdsReadResponse` throws `UDSNegativeResponseError(service, nrc)` with `errorCode`=NRC, exactly what `classifyNrc` expects). **Architect extension (contract §1)**: `Elm327Error` (NO DATA / no response from the ECU) -> `INCONCLUSIVE`, because on hardware an unsupported DID usually returns NO DATA (neither `7F` nor timeout) and with the original catch it would abort — necessary for CA5.
- [x] RF4: `discovery_runner.ts` builds the `UdsDidScanner` with the resource RF2 fixes, keeping serialization through the transport mutex (SPEC 0033, `withQueuedTransport`) — the scanner must NOT bypass the queue (lesson `docs/LESSONS.md §44`). **Done**: `new UdsDidScanner(withQueuedTransport(session.connector, 'send'))` — both scanners route `send` through the same `enqueueTransportOp`.
- [x] RF5: `IDE${hex4}` is no longer used as the internal identity of the sweep; the `id` of `DiscoveredCode` remains the 4-digit `hex4` without a prefix (`'0000'`, `'0093'`...), with no changes to the persistence or UI contract. **Done.**

## Non-Functional Requirements
- Core 100% headless-testable with mocked connector/handler (no hardware), same pattern as `obd_pid_scanner.test.ts`.
- Zero new dependencies. Zero SQLite schema changes or `DiscoveredCode` format changes.
- `MapDidCodec` and `readDataByIdentifier` are not touched (they keep serving the VAG semantic reads); this SPEC only changes the path of the **discovery sweep**.

## Acceptance Criteria
- [x] CA1: with a mocked connector that responds to `22 00 00`, sweeping a range of DIDs (e.g. 0x0000–0x0005) **does not throw `UnknownDidError`** and returns one `DiscoveredCode` per DID. **Verified by test** (`uds_did_scanner.test.ts`, sweep 0x0000-0x0005 -> 6 codes, no throw).
- [x] CA2: a DID that responds `62 00 93 <data>` is classified `SUPPORTED` with correct `payloadLength`/`sampleBytes`; one that responds `7F 22 31` -> `NOT_SUPPORTED`; `7F 22 33` -> `LOCKED`; `7F 22 <other>` -> `NEGATIVE`; timeout -> `INCONCLUSIVE`. **Verified by test** (5 cases + the NO DATA->INCONCLUSIVE case).
- [x] CA3: the request sent for DID `n` is exactly the bytes `22 hi lo` (verified on the connector mock). **Verified by test** (`send.mock.calls` = `[0x22,0x00,0x93]`).
- [x] CA4: the whole mobile suite stays green; the pre-existing tests of `uds_did_scanner.test.ts` and `discovery_runner` are updated to the new contract in the same cycle (caller grep mandatory, `docs/LESSONS.md §35/§36`). **Verified by the orchestrator**: 60 suites / 543 tests green, `tsc --noEmit` EXIT 0. Note (rule §6): `uds_did_scanner.test.ts` did NOT exist (scanner ported in 0028 without a unit test) -> it was CREATED (net coverage), not updated; the only pre-existing test touched was `discovery_runner.test.ts`.
- [x] CA5 (manual, user verification, with hardware): in the real car, "Iniciar descubrimiento" (Start discovery) sweeps the DID range without aborting and lists codes with their states. **VERIFIED by the user (hardware session Vgate + Ibiza, 2026-07-30): discovery "detected many" sensors without aborting. CA closed. (The original bug was the abort with `UnknownDidError` on the first DID; it now sweeps and lists.)**

## Architectural Constraints
- Clean Architecture: the scanner is infrastructure; it consumes the (raw) connector just like `ObdPidScanner`. `raw_read_codec` is the source of frame building/parsing (reuse, do not duplicate UDS logic).
- SOLID/DI: the read resource arrives by injection (testable with a double). Zero new dependencies.

## Affected Files (planned)
- `packages/mobile/src/infrastructure/uds_did_scanner.ts` (MODIFIED — raw read)
- `packages/mobile/src/core/interfaces/uds_did_scanner.ts` (possible signature/DI adjustment)
- `packages/mobile/src/services/discovery_runner.ts` (MODIFIED — scanner construction)
- `packages/mobile/src/infrastructure/uds_did_scanner.test.ts` and `discovery_runner` tests (UPDATED)

## Dependencies / order
- Depends on the raw layer of SPEC 0033 (`raw_read_codec`), already completed.
- Unblocks real discovery; shares the hardware session (CA5) with the pending validations 0024 RF7 / 0033 CA6 / 0034 CA6.

## Estimated Effort
- [X] S/M — changes the read path of a scanner + its wiring, reusing existing code; expected agent wall-clock range 25-50 min (`docs/LESSONS.md §2`). The hardware part (CA5) is a separate user session.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (real bug with the exact symptom and a one-sentence objective) · Specificity 9 (file:line of the root cause and of the already-existing solution; real symbols `buildUdsReadRequest`/`parseUdsReadResponse`) · Context 9 (the code itself documented the gap; raw capability already built in 0033) · Actionability 8 (one bounded decision for the Architect: connector injection signature) · Scope 8 (S/M contained to one scanner). **Score ≈ 8.6/10 -> PASSES.**

## Retrospective

**Result**: green first time, 0 deltas. Tests (Sonnet) + Dev (Opus) in parallel on disjoint files; both landed with the exact shape of the contract. Suite 534->543 (+9), 60 suites, typecheck EXIT 0, coverage 92.23%. The orchestrator's independent verification (production diff + suite + typecheck) confirmed the self-reports.

**Wall-clock**: Dev ~89s, Tests ~180s (parallel). Well below the estimated 25-50 min range — consistent with calibration §2 (count in parallel agent minutes, not person-hours).

**Two process observations**:
1. **The literal fix was not enough for CA5** — the SPEC enumerated `7F`/timeout, but on hardware an unsupported DID returns NO DATA (`Elm327Error`), which the original `catch` would re-throw -> it would abort all the same. The Architect detected it by tracing the error taxonomy of the raw path (`decodeElm327ToUds`) against the declared goal ("sweep without aborting"), and extended the `catch` to `Elm327Error`->INCONCLUSIVE. Grounding the decision in the CA (not only in the enumerated RFs) is what enabled it. Confirms "apply up front the mitigation the design already prescribed" (§4) and the documented-Architect-decision pattern of SPEC 0035 §1.
2. **Phantom test in "Affected Files"** — the SPEC listed `uds_did_scanner.test.ts` "to update"; the contract §0 grep revealed that it did NOT exist (the scanner was ported in SPEC 0028 without its unit test, only covered indirectly by the interface mock of `code_discovery_service.test.ts`). It was created new -> net coverage. Direct evidence for §6 (diff "Affected Files" vs. the real tree before orchestrating) -> see `docs/LESSONS.md §48`.

**Live rules**: none new to CLAUDE.md. Confirms existing rules (exact contracts = green first time; grep of all call-sites §35/§36; mutex §44; measured coverage §26; programmatic metadata verification §36). §48 is evidence reinforcing the §6 already proposed.
