# Trip file format (`ddc-trip` v1)

The JSON file the app writes from Home → «Registro de viaje» → «Exportar viaje», or Logs → «Exportar último viaje» (`ddc-trip-<id>.json`). It holds **every sensor the car supports** sampled over one drive, for machine analysis: compact, lossless, not meant for humans (a separate transformer can make it readable). Producer: `packages/mobile/src/lib/trip_format.ts:encodeTripFile` (SPEC 0069); reference decoder: `decodeTripFile` in the same file.

## How a trip is recorded

- Signals = every `SUPPORTED` code of the persisted discovery: engine mode 01 PIDs (support bitmaps 00/20/40… excluded), engine DIDs, and gateway-unit DIDs (`DID:2203@714`). Identification DIDs `F100-F1FF` (VIN, serials) are never logged.
- A round-robin scheduler (`lib/trip_scheduler.ts`) reads the most overdue signal relative to its tier's period, in batches that share one CAN header (7DF broadcast / 7E0 / a unit). After a unit batch it goes to another unit that is nearly due before returning to the engine.
- Several codes per request (SPEC 0070): once per connection the app probes the link (`infrastructure/link_tuning.ts`): mode 01 on the engine's physical address 7E0, the ELM327 response-count digit, multi-PID mode 01 (up to 6 PIDs per request) and, on its first packed request, multi-DID 0x22 on the engine (up to 3). A batch is read with `sensor_reader.ts:readCodesByRef`, which packs the codes that already answered singly on this connection, split by the lengths they answered with. When multi-PID is on, a PID batch is topped up to a multiple of 6 with PIDs due within half their period (at most 12 per batch). Every packed code still goes through the read tap one by one, so samples and events are unchanged.
- Tiers: `fast` (target 500 ms: load, MAP, rpm, speed, timing, MAF, throttle plate, trims, lambda, pedal; list `FAST_REFS`), `medium` (target 7.5 s: temperatures, voltages, fuel, unit values), `slow` (target 60 s: codes without a catalog entry, bit fields, states, counters, OBD monitoring, airbag counters).
- Rate: the loop measures its own **signals** per second of time spent reading (header switches included) over 15 s windows; requests per second are measured alongside (they differ once a request carries several codes, SPEC 0070). When the signal rate moves by more than 20 %, `planTierPeriods` recomputes the periods. The budget is 90 % of the measured signal rate. Medium and slow keep their targets if fast still gets at least 60 % of the budget. Fast gets the rest, capped at its 2 Hz target. Medium and slow stretch by one common factor when what is left does not cover them.
- Pinned widgets keep polling: they share the transport queue, and their reads are recorded too (one read tap in `sensor_reader.ts:readCode`), counting as the scheduler's read of that signal.
- One trip id across BLE reconnects. Auto-stop after 2/5/10 min (setting on the card) without any successful reading: ignition off, or a link that never comes back. Stored in SQLite (`trips`, `trip_chunks`) in chunks every 30 s or 1,500 samples. The last 10 trips and at most 40 MB are kept, purged when a trip starts.

### Study trips (SPEC 0083)

«Investigar códigos» on the card logs a different trip: `signals` holds only the unknown numeric codes (DIDs without a catalog entry, 1 to 4 bytes) and the known references. `lib/study_scheduler.ts` reads blocks of rpm, manifold pressure and up to 4 unknown codes, so each unknown value has its references a few reads away. It stays on a group of 12 until every code has 40 reads, then moves on. Speed and fuel rate are read every 5 s and the slow references every 60 s, all fixed: `periodsMs.fast` and `periodsMs.slow` are only nominal and there are no `rate` events. The background sweep is paused. Analyse the file with `python scripts/identify_codes.py <file>`.

## Top level

| Field | Meaning |
|---|---|
| `format`, `version` | `"ddc-trip"`, `1`. |
| `tripId` | Local trip id (SQLite row id). |
| `startDay` | Start date, day only (`YYYY-MM-DD`). Every other time is ms relative to the start. |
| `durationMs` | Stop − start; for a trip closed as `interrupted` (app killed), the last sample or event offset. |
| `endReason` | `user` (stopped on the card), `idle` (auto-stop: no successful reading for the set period), `error` (loop failure, see logs), `interrupted` (left open by a crash; closed when the next trip started). |
| `appVersion` | `app.json` `expo.version`. |
| `context` | The bundle v3 context at export time (`docs/DIAGNOSTICS_BUNDLE.md` § `context`): device model, settings, pins, catalog counts and the **discovery summary** (supported/rejected per unit with NRC). Anonymised the same way. |
| `scheduler` | `targetsMs` per tier; `periodsMs` the last applied periods; `rps` the last measured requests/s; `sps` the last measured signals/s (SPEC 0070; equals `rps` without packing); `link` (SPEC 0084: plus `multiPidNote`/`multiDidNote`, text, why a lever is off) the connection's link tuning `{physicalObd, countHint, multiPid, multiDid}` (`multiDid` null until its first packed request; `link` null before the probe). `sps` and `link` are absent from trips recorded before SPEC 0070 (additive, still version 1). `sweep` (SPEC 0071, additive): what the background DID sweep took from the bus during the trip, `{share, requests, busyMs, rps}` (`share` = sweep bus time / trip duration); null when it sent nothing. `critical` (SPEC 0082, additive): `{refs, periodMs}`, the signals read ahead of every other (speed `PID:0D` and the fuel-rate ref) and their last period; null when the trip has none. Their `signals[].tier` stays `fast`. `study` (SPEC 0083, additive): `{groupSize, targetReads, groups: [{refs, startMs, endMs}]}` in a study trip, one entry per pass over a group (`endMs` null = the trip stopped before it was complete); null in a normal trip. |
| `signals[]` | Sent once; the index is the signal id everywhere else (below). |
| `series[]` | Aligned with `signals`: `{ t: [...], v: [...] }` (below). |
| `events[]` | `[tMs, type, signalIndex \| null, info \| null]`, chronological per chunk (below). |
| `stats[]` | Aligned with `signals`: `{ n, fail, hz, failBy }`. |

Since SPEC 0080, «Exportar nuevo/todo» also carries these files in the diagnostics bundle (`trips[]`, v6), with `context: null` there: the bundle's own `context` applies.

## `signals[i]`

| Field | Meaning |
|---|---|
| `ref` | `PID:0C`, `DID:11BD` (engine 7E0), `DID:2203@714` (gateway unit; request id after `@`). |
| `name` | English catalog name (`nameEn`); `null` for a raw code without a catalog entry. |
| `unit` | Catalog unit, or `null`. |
| `decode` | The catalog formula, verbatim: `BYTES_LINEAR {bytes, mul, div, offset, signed?}` → `value = (raw as unsigned or two's complement of the first `bytes` bytes) × mul / div + offset`; `LINEAR {scale, offset}` → `raw × scale + offset`; `BITFIELD {bitPosition}` → bit of byte 0. `null` = raw only. |
| `valid` | Decode validity range `[min, max]`: a decoded value outside it is a fault or a wrong formula. |
| `display` | SPEC 0068 physical range `[min, max]` (what a gauge shows), or `null`. |
| `tier` | `fast` / `medium` / `slow`. |
| `bytes` | Length of the answer, when known: from the discovery or the formula at trip start, corrected by the answers read. It may exceed `decode.bytes`: the formula reads only the first ones. Files exported before 2026-12-30 may carry the formula length here instead for PIDs, or `0`. Exporting such a trip again corrects a length its values do not fit and writes `null` for `0`. |

## `series[i]`

- `t`: delta-encoded timestamps in ms. The first value is the offset from trip start, each next one the gap to the previous sample of **this** signal. Cumulative sum = time since start.
- `v`: the **raw** payload, lossless. For a payload of 6 bytes or fewer it is the big-endian unsigned integer of the bytes after the positive response header (`41 0C` / `62 22 03`): e.g. rpm `1A F8` → `6904`. Longer payloads are uppercase hex. A payload that reads as a 17-character VIN is replaced by `"VIN-MASKED"`. The decoded value is omitted on purpose, because `decode` derives it. A decoded value outside `valid` is an anomaly worth reporting. A raw value that does not fit `bytes` means a file from before 2026-12-30 (see below).
- To decode a number, first write `v` back as `bytes` big-endian bytes, then apply `decode` to the first `decode.bytes` of them; never apply `mul` to the whole integer. Example, PID 14 (voltage in byte A, short term fuel trim in byte B): `41866` = `A3 8A` → `163 × 5` = 815 mV. In a recording whose `bytes` is too small, take the length of the largest `v` of that signal.
- Only successful reads are samples; failures are events.

## `events[]`

| Type | `signalIndex` | `info` |
|---|---|---|
| `start` | null | `{signals, periodsMs}` |
| `stop` | null | `{reason}` (same as `endReason`) |
| `link_lost` / `reconnect` | null | null, or `{unskipped: n}` on `reconnect`: BLE link down/up, the trip continues, and codes skipped on the previous connection are polled again. |
| `fail` | i | `{r, n, last}`: a run of `n` consecutive failures of this signal with the same reason `r`, from `tMs` to `last`. Reasons as in bundle v3 `readings`: `Elm327Error:NO DATA`, `UDSNegativeResponseError:0x31`, `TimeoutError:…`, `EcuSilentError` (ignition off: reads fail without touching the bus). Runs split at chunk boundaries (every 30 s). |
| `decode_fail` | i | `{r, n, last, raw}`: a run of reads whose bytes arrived but the catalog formula rejected them; `raw` = hex of the first one. Counted in `stats.fail`. |
| `skip` | i | `{r}`: not offered on this connection (`CodeNotSupportedError` after NRC 0x31 / NO DATA, or `AdapterUnsupportedError`); not polled again until the next reconnection. |
| `ecu_silent` / `ecu_answering` | null | null. The engine stopped/resumed answering (ignition). |
| `copilot` | null | `{on}`: «Modo copiloto» toggled. |
| `study_group` | null | `{group, refs}` (SPEC 0083): the study trip starts reading this group; `group` counts from 1. |
| `rate` | null | `{rps, sps, periodsMs}`: the scheduler re-planned (`sps` since SPEC 0070; the plan follows `sps`). |

## `stats[i]`

`n` samples, `fail` failed reads (sum of `fail` and `decode_fail` runs), `hz` = `n / (durationMs / 1000)` achieved rate, `failBy` = failures per reason.

## Size (measured)

Headless simulation `src/infrastructure/simulation/simulated_trip.test.ts`: `SIM:vag_gateway` with 33 signals (9 fast, 13 medium, 11 slow), a virtual 100 ms per adapter exchange (AT commands included) plus 10 ms per extra CAN frame of a reply, 40 minutes, and a 30 s link drop at minute 20. The same trip runs twice: with every SPEC 0070 lever on (the app's path) and over a `legacyClone` adapter (no count digit, no multi-PID/DID: one code per request, the SPEC 0069 behaviour). Measured on 2026-12-06:

| Measure | Single requests (legacy clone) | Packed (SPEC 0070) |
|---|---|---|
| Measured rate | 6.34 req/s = 6.34 signals/s | 5.36 req/s, **23.5 signals/s** |
| Periods | fast 2.6 s, medium 7.5 s, slow 60 s | fast 0.59 s, medium 7.5 s, slow 60 s |
| Achieved per signal | fast 0.30 Hz, medium 0.12 Hz, slow 0.019 Hz | fast **1.05 Hz**, medium 0.17 Hz, slow 0.029 Hz |
| Samples | 10,722 | 28,774 |
| File size | ~201 KB (18.6 bytes per sample) | 577,013 bytes (20.1 bytes per sample) |
| Gzip (Node zlib, for reference) | 14.5 KB (7 %) | 36.2 KB (6 %) |

The simulator's adapter answers as fast whatever the count digit, so the packed figure owes nothing to the hint; it is multi-PID/DID packing plus no ATSH switch between PIDs and engine DIDs.

Rule of thumb for a real trip: bytes ≈ 20 × samples, and samples ≈ achieved signals/s × duration. At 10-25 signals/s that is 0.7-1.8 MB per 40 minutes, well inside the 40 MB retention cap. No gzip: the app has no zlib without adding a native dependency (SPEC 0064 decision). The 7 % ratio above is the case for adding one later if files get large.

## Expected per-tier rates (from `planTierPeriods`)

Since SPEC 0082 the critical signals (speed and fuel rate) are planned first: a 2 s target, from at most half the budget; the tiers below share what is left. At 1.3 signals/s (the trips of 2026-12-20) that is about one critical read each every 3.4 s, the other fast signals every ~37 s and slow ones about once an hour. Medium and slow signals are first read spread over one target period of their tier, from the trip start. The tables below predate SPEC 0082 and leave the critical share out.

Per signal, for a car like ours (about 14 fast, 25 medium and 20 slow signals), by **signals per second** (since SPEC 0070 the plan budgets signals, and one request may carry up to 6 PIDs):

| Signals/s | fast (each) | medium (each) | slow (each) |
|---|---|---|---|
| 3 | 0.12 Hz | every 26 s | every 204 s |
| 5 | 0.19 Hz | every 15 s | every 122 s |
| 8 | 0.31 Hz | every 9.5 s | every 76 s |
| 10 | 0.39 Hz | every 7.6 s | every 61 s |
| 15 | 0.70 Hz | every 7.5 s | every 60 s |
| 20 | 1.0 Hz | every 7.5 s | every 60 s |
| 30 | 1.7 Hz | every 7.5 s | every 60 s |

Model for the Ibiza 6F on the Vgate (SPEC 0070; the 13-minute drive of 2026-12-06 measured ~2.8 requests/s, i.e. ~357 ms per request including the idle gaps of a 1 Hz screen poll, so the link's real capacity may be higher). Assumptions: every fast signal is a PID, 60 % of medium/slow signals are PIDs, a packed request of 6 PIDs costs one request plus 10 ms per extra CAN frame, and the count digit and physical addressing save nothing (their gain is unmeasured):

| | Requests/s | Signals/s | fast (each) | medium | slow |
|---|---|---|---|---|---|
| One code per request (before SPEC 0070, or a clone that rejects multi-PID) | 2.8 | **2.8** | 0.11 Hz (every ~9 s) | every 27 s | every 218 s |
| Multi-PID (6 per request) | 2.7 | **~9.1** | 0.35 Hz (every ~2.9 s) | every 8.4 s | every 67 s |

Whatever the count digit and 7E0 addressing save per request multiplies both rows. 1-2 Hz on every fast signal needs 20-30 signals/s; with multi-PID that is about 4-6 requests/s, within reach of an ELM327 if a request takes under ~200 ms. The real numbers are AC8 of SPEC 0070 (**manual user verification**): the trip file's `scheduler.rps`/`sps`/`link` and the `throughput` log rows of the diagnostics bundle (one per minute: requests, signals, busy ms, rps, sps, link tuning; since SPEC 0071 also `sweepRequests`/`sweepBusyMs` of the background DID sweep).
