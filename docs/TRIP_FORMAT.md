# Trip file format (`ddc-trip` v1)

The JSON file the app writes from Home → «Registro de viaje» → «Exportar viaje», or Logs → «Exportar último viaje» (`ddc-trip-<id>.json`). It holds **every sensor the car supports** sampled over one drive, for machine analysis: compact, lossless, not meant for humans (a separate transformer can make it readable). Producer: `packages/mobile/src/lib/trip_format.ts:encodeTripFile` (SPEC 0069); reference decoder: `decodeTripFile` in the same file.

## How a trip is recorded

- Signals = every `SUPPORTED` code of the persisted discovery: engine mode 01 PIDs (support bitmaps 00/20/40… excluded), engine DIDs, and gateway-unit DIDs (`DID:2203@714`). Identification DIDs `F100-F1FF` (VIN, serials) are never logged.
- A round-robin scheduler (`lib/trip_scheduler.ts`) reads the most overdue signal relative to its tier's period, in batches that share one CAN header (7DF broadcast / 7E0 / a unit). After a unit batch it goes to another unit that is nearly due before returning to the engine.
- Tiers: `fast` (target 500 ms: load, MAP, rpm, speed, timing, MAF, throttle plate, trims, lambda, pedal; list `FAST_REFS`), `medium` (target 7.5 s: temperatures, voltages, fuel, unit values), `slow` (target 60 s: codes without a catalog entry, bit fields, states, counters, OBD monitoring, airbag counters).
- Rate: the loop measures its own requests per second of time spent reading (header switches included) over 15 s windows. When the rate moves by more than 20 %, `planTierPeriods` recomputes the periods. The budget is 90 % of the measured rate. Medium and slow keep their targets if fast still gets at least 60 % of the budget. Fast gets the rest, capped at its 2 Hz target. Medium and slow stretch by one common factor when what is left does not cover them.
- Pinned widgets keep polling: they share the transport queue, and their reads are recorded too (one read tap in `sensor_reader.ts:readCode`), counting as the scheduler's read of that signal.
- One trip id across BLE reconnects. Auto-stop after 2/5/10 min (setting on the card) without any successful reading: ignition off, or a link that never comes back. Stored in SQLite (`trips`, `trip_chunks`) in chunks every 30 s or 1,500 samples. The last 10 trips and at most 40 MB are kept, purged when a trip starts.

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
| `scheduler` | `targetsMs` per tier; `periodsMs` the last applied periods; `rps` the last measured requests/s. |
| `signals[]` | Sent once; the index is the signal id everywhere else (below). |
| `series[]` | Aligned with `signals`: `{ t: [...], v: [...] }` (below). |
| `events[]` | `[tMs, type, signalIndex \| null, info \| null]`, chronological per chunk (below). |
| `stats[]` | Aligned with `signals`: `{ n, fail, hz, failBy }`. |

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
| `bytes` | Payload length when known (from the formula or the discovery). |

## `series[i]`

- `t`: delta-encoded timestamps in ms. The first value is the offset from trip start, each next one the gap to the previous sample of **this** signal. Cumulative sum = time since start.
- `v`: the **raw** payload, lossless. For a payload of 6 bytes or fewer it is the big-endian unsigned integer of the bytes after the positive response header (`41 0C` / `62 22 03`): e.g. rpm `1A F8` → `6904`. Longer payloads are uppercase hex. A payload that reads as a 17-character VIN is replaced by `"VIN-MASKED"`. The decoded value is omitted on purpose, because `decode` derives it. A decoded value outside `valid`, or a raw value that does not fit `bytes`, is an anomaly worth reporting.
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
| `rate` | null | `{rps, periodsMs}`: the scheduler re-planned. |

## `stats[i]`

`n` samples, `fail` failed reads (sum of `fail` and `decode_fail` runs), `hz` = `n / (durationMs / 1000)` achieved rate, `failBy` = failures per reason.

## Size (measured)

Headless simulation `src/infrastructure/simulation/simulated_trip.test.ts`: `SIM:vag_gateway` with 33 signals (9 fast, 13 medium, 11 slow), a virtual 100 ms per adapter exchange (AT commands included), 40 minutes, and a 30 s link drop at minute 20. Measured on 2026-12-06:

| Measure | Value |
|---|---|
| File size | **201,735 bytes** (~197 KiB; runs vary by under 0.5 %) |
| Gzip (Node zlib, for reference) | 14,511 bytes (7 %) |
| Samples | 10,819 → **18.6 bytes per sample** |
| Measured rate | 6.3 req/s; periods fast 2.5 s, medium 7.5 s, slow 60 s |
| Achieved per signal | fast 0.30 Hz, medium 0.12 Hz (every ~8 s), slow 0.019 Hz (about once a minute) |

Rule of thumb for a real trip: bytes ≈ 18.6 × samples, and samples ≈ achieved reads/s × duration. At 5-10 req/s that is 1-2 MB per hour, well inside the 40 MB retention cap. No gzip: the app has no zlib without adding a native dependency (SPEC 0064 decision). The 7 % ratio above is the case for adding one later if files get large.

## Expected per-tier rates (from `planTierPeriods`)

Per signal, for a car like ours (about 14 fast, 25 medium and 20 slow signals). The Vgate's real rate is unknown: it is AC8 of SPEC 0069, **manual user verification**.

| Adapter rate | fast (each) | medium (each) | slow (each) |
|---|---|---|---|
| 3 req/s | 0.12 Hz | every 26 s | every 204 s |
| 5 req/s | 0.19 Hz | every 15 s | every 122 s |
| 8 req/s | 0.31 Hz | every 9.5 s | every 76 s |
| 10 req/s | 0.39 Hz | every 7.6 s | every 61 s |
| 15 req/s | 0.70 Hz | every 7.5 s | every 60 s |

1-2 Hz on every fast signal needs about 20-30 req/s with 14 fast signals. A single ELM327 request/response link will not get there; the scheduler degrades all signals in one tier evenly instead of starving any.
