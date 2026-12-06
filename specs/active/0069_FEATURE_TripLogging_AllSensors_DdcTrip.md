# SPEC 0069 — Trip logging: every supported sensor over a drive, `ddc-trip` v1

Status: active (implemented; AC8 pending manual verification) · prompt-score 8/10 (clarity 9, specificity 9, context 8, actionability 9, scope 6) · Estimated effort: M (1-2 days) · Depends on: 0033 (readCode), 0057/0062 (multi-ECU discovery, unit DIDs, per-unit grouping), 0060 (copilot), 0064 (bundle v3 `context`, anonymisation), 0068 (display ranges) · Feeds: AI analysis of real drives (a human-readable transformer is out of scope)

## Objective

On the real 13-minute drive of 2026-12-06 the app made ~2,165 requests (~2.8 req/s) and polled only the sensors on screen. To check whether the data is right and to find anomalies, the user needs **every sensor the car supports** sampled over a 30-40 minute drive, in a compact file meant for machine analysis. Today's gaps (verified in code):

- Polling covers only pinned/visible refs (`useLiveReadings` callers).
- «Grabar sesiones» stores raw ELM327 frames per connection; each reconnection is a new recording.
- Bundle v3 caps at 50,000 frames and keeps only per-minute min/max/last per ref.

## Requirements

- **RF1 Start/stop.** One big «Registro de viaje» control on Home (always visible when connected or while a trip runs; usable in driving mode: no text field, 72 dp button). Start needs a connection and a persisted discovery; stop always works. One trip id survives BLE reconnects: link lost / reconnected are events, the logger waits for the session and resumes. Auto-stop after a configurable period without any successful reading (covers ignition off, `EcuSilentError`, and a link that never comes back): chips 2 / 5 / 10 min (`app_meta` `trip_idle_stop_min`, default 5). Screen kept on while a trip runs (`useKeepAwakeWhile`, mounted in `App.tsx`). Pinned widgets keep polling: they share the transport mutex, and every `readCode` outcome — the trip's and the widgets' — is recorded through one read tap, so a widget read also counts as the scheduler's read of that ref (no double polling).
- **RF2 Scheduler (pure, `lib/trip_scheduler.ts`).** Signals = every `SUPPORTED` code of the persisted discovery (engine mode 01 PIDs except support bitmaps, engine DIDs, unit DIDs from 0062), minus the identification range `DID F100-F1FF` (VIN and serials, privacy). Tiers from `tierFor(ref, def)`: an explicit `FAST_REFS` list (load 04, MAP 0B, rpm 0C, speed 0D, timing 0E, MAF 10, throttle 11, trims 06/07, lambda 24/34/44, pedal 49/4A/4C, relative throttle 45/47) → `fast` (target 500 ms); no catalog entry, `vizKind` value/state/bits, or category «Monitoreo OBD»/«Seguridad» → `slow` (60 s); the rest (temperatures, voltages, fuel, unit values) → `medium` (7.5 s). Pick = most overdue relative to its period (`(now-due)/period`), ties by tier then order. Batch = the due signals that share the winner's header (7DF / 7E0 / unit), capped at 8; for a gateway unit also the ones due within half a period, so headers switch once per batch. A ref flagged unsupported for the session (`CodeNotSupportedError`) is skipped with one event.
- **RF3 Adaptive rate.** A throughput meter (EWMA of bus latency of requests that reached the bus) gives the achieved requests/s. Every 15 s `planTierPeriods(counts, rps)` recomputes the periods: budget = 90 % of rps; fast gets `max(60 % budget, budget − medium/slow demand)` capped at its 2 Hz target; medium/slow are stretched proportionally if the rest does not cover them. A change > 15 % is a `rate` event. Per-signal achieved Hz is in the stats.
- **RF4 Storage.** Migration v4: `trips` (id, started_at, ended_at, end_reason, meta_json, bytes, samples) and `trip_chunks` (trip_id, seq, payload). Samples are buffered and written as one chunk (one transaction: chunk insert + trip update) every 30 s or 1,500 samples, and on stop. Never a write per sample. Retention: last `MAX_TRIPS` 10 and `MAX_TRIP_BYTES` 40 MB, oldest first, never the active trip; purged by `startTrip` (production call-site, §36), which also closes trips left open by a crash (`end_reason` `interrupted`).
- **RF5 `ddc-trip` v1 file.** `ddc-trip-<id>.json`: header (`format`, `version`, `tripId`, `startDay` YYYY-MM-DD, `durationMs`, `endReason`, `appVersion`, `context` = bundle v3 context incl. the discovery summary, `scheduler` targets and final rps), `signals[]` sent once (`ref` `PID:0C`/`DID:2203@714`, `name` (English), `unit`, `decode` as in the catalog, `valid` [min,max], `display` [min,max] from 0068, `tier`, `bytes`), `series[]` aligned with `signals` = `{ t: [delta ms], v: [raw] }` (first delta from trip start; raw = big-endian unsigned integer of the payload, or uppercase hex when longer than 6 bytes; the decoded value is omitted, it is derivable), `events[]` = `[tMs, type, signalIndex|null, info]` (start, stop, link_lost, reconnect, fail (runs of the same reason merged with `n`), decode_fail with raw hex, skip, ecu_silent/ecu_answering, copilot, rate), `stats[]` aligned with signals = `{ n, fail, hz, failBy }`. A pure `decodeTripFile` restores per-signal `{tMs, raw}` (round trip). Export from Home («Exportar viaje», last trip) and Logs («Exportar último viaje»). No gzip: there is no zlib without a native dependency (SPEC 0064 decision); the doc states the measured gzip ratio so it can be revisited. Format and exact measured size of a simulated 40-minute trip in `docs/TRIP_FORMAT.md`.
- **RF6 Anonymisation.** No VIN (F1xx excluded, `anonymizeValue` over header/context), no MAC, no location; times relative to start, the start as day only.
- **RF7 Simulator.** A headless 40-minute trip over `SimulatedEcuPipe('vag_gateway')` with a virtual clock (100 ms per adapter exchange, AT commands included), a 30 s link drop at minute 20, real discovery → scheduler → `readCode` → tap → chunks → file → decode.

## Out of scope

- Per-bit signals (0066), new catalog entries, a human-readable transformer, gzip, GPS, background service (JS runs only with the app open; keep-awake covers the screen).

## Acceptance criteria

- [x] AC1 `trip_scheduler.test.ts`: fairness (fast signals within ±1 read of each other over a simulated window), tier periods respected, unit batching (one header switch per batch), skip, `planTierPeriods` at 3/6/10 rps.
- [x] AC2 `trip_format.test.ts`: encoder/decoder round trip (deltas, raw ints, long hex), events merge, stats Hz, F1xx exclusion, no VIN in output.
- [x] AC3 `trip_logger.test.ts`: one trip id across a reconnect (link_lost + reconnect events), auto-stop on idle, chunked writes (no write per sample), widget reads recorded and counted by the scheduler, stop cancels the loop (no timer or write after stop).
- [x] AC4 `trip_retention.test.ts`: purge by count and by bytes, active trip kept, orphan trips closed; call-site `startTrip`.
- [x] AC5 `simulated_trip.test.ts` (RF7): 40 simulated minutes end to end; file size measured and stated in `docs/TRIP_FORMAT.md`; per-tier achieved rates reported.
- [x] AC6 `TripLogCard` component test: start disabled without connection/discovery, recording status text, stop, export button.
- [x] AC7 `check.ps1` green.
- [ ] AC8 Achieved Hz on the Vgate and a real 30-40 min drive — **manual user verification**.

## Affected files (from `.claude/PROJECT_MAP.md`)

`services/sensor_reader.ts` (read tap), `db/schema.ts`, `db/migrations.ts`, new `lib/trip_scheduler.ts`, `lib/trip_format.ts`, `lib/trip_retention.ts`, `services/trip_logger.ts`, `services/trip_repository.ts`, `services/trip_export.ts`, `store/trip_store.ts`, `components/TripLogCard.tsx`, `screens/HomeScreen.tsx`, `screens/LogsScreen.tsx`, `App.tsx`, `infrastructure/simulation/simulated_trip.test.ts`, `docs/TRIP_FORMAT.md`, `docs/index.html`, `.claude/PROJECT_MAP.md`.

## Closing notes (2026-12-06)

- Deviations: the rate is measured over 15 s windows (reads / time spent reading, blended 50/50) with 20 % hysteresis instead of a per-request EWMA. The EWMA swung with unit header switches (97 re-plans in one simulated trip). The scheduler also chains gateway units (unit → unit without returning to the engine header). Skipped codes are polled again after a reconnect, because sensor_reader's flag is per connection. Decode failures are merged into runs like other failures.
- Measured (simulated, 100 ms per adapter exchange): 40 min = 201,735 bytes (gzip 14.5 KB), 10,819 samples, 6.3 req/s; per signal fast 0.30 Hz, medium 0.12 Hz, slow 0.019 Hz. 1-2 Hz per fast signal needs ~20-30 req/s, which no single ELM327 link reaches; the doc has the per-rate table.
- Pending: AC8 on the car (achieved req/s on the Vgate, a 30-40 min drive, then analysis of the exported file).
