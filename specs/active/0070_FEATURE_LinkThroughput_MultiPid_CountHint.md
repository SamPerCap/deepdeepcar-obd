# SPEC 0070 — Link throughput: multi-PID requests, response-count hint, physical addressing

Status: active (implemented; AC8 pending manual verification) · prompt-score 8/10 (clarity 9, specificity 9, context 9, actionability 8, scope 6) · Estimated effort: M (1-2 days) · Depends on: 0033 (readCode), 0057/0061/0062 (per-ECU addressing, gateway units), 0063 (read-only guard), 0069 (trip scheduler, `ddc-trip` v1) · Feeds: AC8 of 0069 (dense 30-40 min trips for AI anomaly analysis)

## Objective

The app reads one code per ELM327 request. On the real car (Vgate iCar Pro BLE «ELM327 v2.3», Seat Ibiza 6F 1.0 TSI, ISO 15765-4 CAN 11-bit 500k) the 13-minute log of 2026-12-06 made ~2,165 requests (~2.8 req/s). With ~14 fast signals the trip logger samples each one only every ~8 s (`docs/TRIP_FORMAT.md`, «Expected per-tier rates»). Raise **signals per second** without changing what is read, each lever probed per connection with a fallback to today's behaviour.

Verified in code (2026-12-06): mode 01 always goes to the functional header 7DF and engine DIDs to 7E0 (`elm327_device_connector.ts:selectHeader`), so mixing them switches `ATSH` (13/14 switches in the 13-min log); every request waits for the adapter's timeout after the last answer (no count hint); one PID or DID per request (`sensor_reader.ts:readPidBytes`/`readDidBytes`).

## Levers and decisions

| # | Lever | Decision |
|---|---|---|
| 1 | Multi-PID mode 01 (`01 0C 0D 05 11 0B 0E`, up to 6 PIDs: a request must fit one CAN frame) | **Implement.** Probed; packs only PIDs that already answered singly this session; lengths learned from those answers. |
| 2 | Response-count hint (`010C1`) | **Implement**, only with physical addressing (one responder: a hint of 1 on 7DF could return the gearbox's answer and leave the engine's in the buffer). The digit is the number of **CAN frames** expected (1 + ceil((L−6)/7) for an L-byte reply): if the adapter counts messages instead, the hint only loses its gain. |
| 3 | Physical addressing for engine polling (mode 01 on 7E0) | **Implement** for `sensor_reader` reads only; discovery, DTCs, mode 06/09 stay functional (they need every ECU). PIDs and engine DIDs then share 7E0: no `ATSH` switch between them. |
| 4 | Timing (`ATAT2`, measured `ATST`) | **Not implemented.** With the count hint the adapter returns on the last expected frame, so the timeout only matters for NO DATA (flagged once per code) and for adapters without the hint. `ATAT2` can cut slow gateway-unit answers (routed through J533); a measured `ATST` needs the ECU latency, which the app cannot measure separately from BLE. Revisit with the first real-car export (logged per-request latency). |
| 5 | Multi-DID UDS (`22 xxxx yyyy`, up to 3 DIDs per single-frame request) | **Implement** for engine (7E0) raw DIDs, lazily probed on the first packed request; unknown on VAG. Gateway units keep single DIDs (they answer through J533; not worth the risk). |

## Requirements

- **RF1 Pure codec** `infrastructure/multi_read_codec.ts`: `buildMultiPidRequest(pids)`, `parseMultiPidResponse(resp, pids, lengthOf)` → `Map<pid, Buffer>` (walks the reply: id byte, then its known length; an id not requested, an unknown length or a short remainder → `ProtocolError`; omitted ids are simply absent), `buildMultiDidRequest`/`parseMultiDidResponse` (2-byte ids, `7F` → `UDSNegativeResponseError`), `expectedFrames(len)`. Lengths come from this session's own single answers (the catalog decode's byte count is only a lower bound: PID 24 decodes 2 of its 4 bytes); a code without a learned length is read singly.
- **RF2 Connector** `send(data, target?, options?)` / `sendAllEcu(..., options?)` with `{ physical?: boolean; responses?: number }`: `physical` sends an OBD mode on the physical header; `responses` (1-15) appends the hint digit. A hinted reply that is only `7F xx 78` (response pending) is drained and re-sent once without the hint (the final answer must never land in the next request). Existing callers (two arguments) unchanged.
- **RF3 Link tuning probe** `infrastructure/link_tuning.ts:probeLinkTuning(send)`, run lazily once per connection before the first batch read (own transport ops, so a connection that never batches stays byte-identical, as SPEC 0061 did): (1) `01 00` physical → `physicalObd`; if it fails, `01 00` functional is the baseline (neither answers = inconclusive, probe again after 30 s); physical first because connect already leaves `ATSH7E0` (no header switch, one request fewer), (2) if physical, `01 00` + hint `1` → `countHint` only when the reply is exactly `41 00` + 4 bytes (an adapter that forwards the digit as a data byte gets a longer multi-PID answer), (3) `01 00 PP` (PP = first of 0C/0D/05/04 advertised by the bitmap) → `multiPid` if both PIDs come back with the expected lengths and the bitmap matches (1). Every decision is a `logDecision` (rule, measured, result). Multi-DID (`multiDid`) is probed by its first packed request.
- **RF4 Batch read** `services/sensor_reader.ts:readCodesByRef(refs)` → `{ items: [{ref, value} | {ref, error}], requests }`: engine PIDs packed up to 6 per request, engine raw DIDs up to 3, everything else through `readCode`. Every item still goes through the same pre-checks (unsupported flag, ECU silent), `sampleReading` and read tap as `readCode`. A packed reply missing a previously answered code → that code is read singly; a reply carrying only the first code, a malformed reply, or an NRC to a packed DID request → that packing disabled for the session (`logDecision`) and the batch finished singly. Single reads also use physical addressing and the hint (when the reply length is known). One transport op per bus request (priorities keep working).
- **RF5 Callers** (§35/§44): `hooks/useLiveReadings` reads each cycle with `readCodesByRef` (per-ref `read` still injectable); `services/trip_logger` reads each batch with `readBatch`, its meter counts signals and requests, and `planTierPeriods` budgets **signals/s**; `lib/trip_scheduler` packs PIDs: `setPackSize(n)` tops a PID batch up to a multiple of `n` with PIDs due within half their period (cap 12).
- **RF6 Visibility.** `ddc-trip` `scheduler` gains `sps` (signals/s) and `link` (`physicalObd`, `countHint`, `multiPid`, `multiDid`; null before the probe), still version 1 (additive). `sensor_reader` logs one `throughput` row per 60 s window (`requests`, `signals`, `busyMs`, `rps`, `sps`, `link`), so the diagnostics bundle shows the gain. `docs/TRIP_FORMAT.md` rate table in signals/s.
- **RF7 Simulator** `SimulatedEcuPipe`: multi-PID replies (single and multi-frame), the count digit, options `legacyClone` (hint → `?`, multi-PID → first PID only, multi-DID → `7F 22 13`), `noPhysicalObd` (engine ignores mode 01 on 7E0).

## Out of scope

- Write services (read-only guard unchanged; `22` with several DIDs is still service 22).
- Mode 01 on other ECUs, multi-DID on gateway units, CAN 29-bit tuning, `ATAT2`/`ATST` (lever 4).

## Acceptance criteria

- [x] AC1 `multi_read_codec.test.ts`: oracles computed from the request (§14): single/multi-frame splits, omitted PIDs, truncated reply, unknown id, unknown length, DID NRC, `expectedFrames`.
- [x] AC2 `link_tuning.test.ts` over the simulator: full adapter → all on; `legacyClone` → hint and multi-PID off; `noPhysicalObd` → physical and hint off; ECU silent → inconclusive; decisions logged.
- [x] AC3 `sensor_reader` batch tests: packed request bytes, fallback to singles (missing code, first-only, malformed, DID NRC → disabled), taps/samples per item, flags (unsupported, ECU silent) respected, response-pending drain.
- [x] AC4 `trip_scheduler.test.ts`: PID batches topped up to the pack size with nearly-due PIDs; unchanged with pack size 1.
- [x] AC5 `trip_logger`/`simulated_trip.test.ts`: batches read through `readBatch`, meter in signals/s, `scheduler.sps`/`link` in the file; simulated 40-min trip signals/s with and without `legacyClone` reported in `docs/TRIP_FORMAT.md`.
- [x] AC6 `useLiveReadings` reads a cycle as one batch; existing tests pass.
- [x] AC7 `check.ps1` green; callers of `send`/`readCode` grepped (§35, §44).
- [ ] AC8 Real-car signals/s with the Vgate (`throughput` log rows and `scheduler.sps` of the next export) — **manual user verification**.

## Affected files (from `.claude/PROJECT_MAP.md`)

New `infrastructure/multi_read_codec.ts`, `infrastructure/link_tuning.ts`; `infrastructure/ble/elm327_device_connector.ts`, `services/sensor_reader.ts`, `hooks/useLiveReadings.ts`, `lib/trip_scheduler.ts`, `lib/trip_format.ts`, `services/trip_logger.ts`, `services/trip_service.ts`, `infrastructure/simulation/simulated_ecu_pipe.ts`, tests next to each, `docs/TRIP_FORMAT.md`, `docs/index.html`, `.claude/PROJECT_MAP.md`.

## Closing notes (2026-12-06)

- Deviations: the probe sends `01 00` physical first (connect already leaves `ATSH7E0`) and uses functional only as a fallback baseline. The hint probe needs a reply of exactly 6 bytes (an adapter that forwards the digit as a data byte would otherwise pass). Packed DIDs need an open engine session (otherwise single reads, which reopen it). `readCodesByRef` dedupes refs and takes `shouldStop` (live poller unmount, trip stop). The trip card shows signals/s.
- Measured (simulated `SIM:vag_gateway`, 100 ms per exchange + 10 ms per extra frame, 40 min): single requests (legacy clone) 6.34 req/s = 6.34 signals/s, fast 0.30 Hz; packed 5.36 req/s = 23.5 signals/s, fast 1.05 Hz. Model for the Ibiza at the measured 2.8 req/s: 2.8 → ~9.1 signals/s (fast every ~9 s → every ~2.9 s), not counting the hint and 7E0 savings (unmeasured).
- Pending: AC8 on the car (the next export's `scheduler.rps`/`sps`/`link` and `throughput` log rows).
