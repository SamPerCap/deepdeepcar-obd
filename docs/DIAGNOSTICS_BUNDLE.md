# Diagnostics bundle format (`ddc-bundle` v6)

The JSON file the app writes from Logs → «Exportar nuevo» / «Exportar todo» (`ddc-bundle-<epochMs>.json`). It is the only view of what the app did on the real car, so this page says what every field means and how to use it. Producer: `packages/mobile/src/services/diagnostics_export.ts:exportDiagnosticsBundle` (SPEC 0064; v1/v2: SPEC 0054; v4: SPEC 0065; v5: SPEC 0071; v6: SPEC 0080).

## Top level

| Field | Meaning |
|---|---|
| `format` | Always `"ddc-bundle"`. |
| `version` | `6`. v6 added `trips`, `scope.tripIds`, `scope.ioLogsInTrace`, `sessions[].framesTruncated` and grouped `summary.commands` keys (SPEC 0080); v5 added `context.didSweep.units` and `.background` (SPEC 0071); v4 added `context.didSweep` (SPEC 0065); v3 is otherwise identical. v2 had a single `trace` instead of `sessions` and no `context`. |
| `exportedAt` | Day only (`YYYY-MM-DD`). |
| `appVersion` | `app.json` `expo.version`. There is no git sha at runtime. |
| `scope` | Which slice this file holds (below). |
| `context` | App/phone/settings/discovery at export time (below). `null` only if collection itself failed. |
| `sessions` | One entry per recorded connection session, oldest first (below). |
| `trips` | `ddc-trip` v1 files (`docs/TRIP_FORMAT.md`), ascending trip id, same objects the trip card exports but with `context: null` (the bundle `context` applies). A trip still being logged travels up to its last flushed chunk. |
| `logs` | `app_logs` rows, oldest first (below). |

## `scope`

| Field | Meaning |
|---|---|
| `mode` | `"new"`: only what the previous export did not carry. `"all"`: everything still retained. |
| `sinceLogId` | Logs with `id` strictly greater than this. `0` = from the oldest retained. |
| `untilLogId` | Highest log `id` in the file; `null` when there are no logs. |
| `recordingIds` | The `sessions[].recordingId` values, in order. |
| `tripIds` | The `trips[].tripId` values, in order. |
| `ioLogsInTrace` | Recordings whose `elm327_io` log rows were left out because their whole trace travels (the rows repeat the tx/rx frames). Their counts stay in `sessions[].logSummary`. |

The export cursor advances to `untilLogId` (rows left out by `ioLogsInTrace` included), to the highest recording id and to the highest trip id, except the recording and the trip still in progress, which the next `"new"` export carries again, complete. Retention: logs 3 days, then 40,000 `elm327_io` rows (about 45 min of driving at 14-15 req/s) and 20,000 rows of every other tag; recordings: the 20 most recent; trips: the 10 most recent.

## `context`

Each sub-field is `null` if its source failed (a `diagnostics_export` warning in `logs` says why).

| Field | Meaning |
|---|---|
| `device` | `os` (`android`), `osVersion` (API level), `manufacturer`, `model`, `androidRelease`. No serial, fingerprint or device name. |
| `settings.recordingEnabled` | «Grabar sesiones». When `false`, `sessions` is empty: no ELM327 frames, no adapter banner; only logs. |
| `settings.demoMode`, `settings.copilot` | Demo flag; «Modo copiloto» state at export time. |
| `pinnedWidgets` | Pinned sensor refs (`PID:0C`, `DID:24FC`, `DID:0030@7E1`) after dropping pins the ECU rejected. |
| `catalog` | Entry counts of the bundled catalogs: `obdStandard` (SAE J1979), `obdb` (OBDb DIDs), `vag` (curated VAG DIDs). A change means a different catalog build. |
| `discovery[]` | Persisted discovery result per `(vehicleId, ecu)`: `lastSeenAt` (epoch ms), `counts` (`kind → status → n`), `supported` (`KIND:ID`), `rejected` (`{kind, id, status, nrc}`; `nrc` is a hex byte such as `"31"` request out of range, `"33"` security access denied, `"7F"` service not supported in active session, or `null`). Statuses: `SUPPORTED`, `NOT_SUPPORTED`, `LOCKED`, `ERROR`, etc. (`core/value_objects/discovered_code.ts`). |
| `didSweep` | Exploratory DID sweep (SPEC 0065, «Exploración de centralitas»), every run of the vehicle so far (below). |

### `context.didSweep`

What the read-only `22 xxxx` sweep found per unit. Use it to see which DIDs each unit answers and with how many bytes, then correlate the raw values with a trip file (`docs/TRIP_FORMAT.md`) and controlled actions to work out their meaning.

| Field | Meaning |
|---|---|
| `runs[]` | Progress per chunk (≤ 256 DIDs, aligned to 0x100): `ecu` (request address, `7E0`, `714`…), `start`/`end` (DID range, integers), `doneUntil` (last DID probed; `end` = chunk complete; `start - 1` never stored), `startedAt`/`updatedAt` (epoch ms). A chunk that stopped half way (pause, ignition off, link loss) has `doneUntil < end`; the background sweep resumes from there on the next connection (SPEC 0071). |
| `chunks[]` | One row per chunk segment run: `ecu`, `start`, `end`, `n` (requests answered or classified), `positive`, `nrcCounts` (NRC hex → count; `31` request out of range = DID absent, `33` security access denied, `22` conditions not correct, `7F`/`7E` not in this session, `12`/`13` other rejections), `noResponse` (NO DATA or a single timeout), `errors` (busy `21` twice, three timeouts in a row then a failed retry, no flow control for a multi-frame answer, malformed echo), `durationMs`, `at`. `durationMs / n` is the real time per request. |
| `units[]` | SPEC 0071. One row per unit known to the sweep (present in the last discovery or with progress): `ecu`, `name` (Spanish unit name), `planned` (DIDs in its default ranges plus custom ones), `done`, `pct` (floor; 100 only when nothing is pending), `hits`, `state` (`done` / `running` / `pending` / `absent` = not found by the last discovery). |
| `background` | SPEC 0071. Settings at export time: `enabled` («Explorar centralitas en segundo plano»), `order` (stored unit order; empty = default: small units first, the engine last), `share` (most of the bus time the sweep takes while a trip logs, `0.2`). |
| `hits[]` | Every positive answer, no cap: `ecu`, `did` (4 hex), `hex` (full payload after `62 hi lo`, uppercase, never truncated), `length` (bytes), `session` (`01` default, `03` extended: the DID first answered NRC 22/33/7E/7F and answered after `10 03`). |

The sweep never reads `F18C`, `F17C` or `F190`. A VIN-like ASCII run inside a hit (17+ VIN characters with a digit and a letter outside A-F) is replaced by `X` bytes (`58`) before export.

## `sessions[]`

One per non-empty recording (a recording = one connection with «Grabar sesiones» on; failed connects leave no frames and are skipped).

| Field | Meaning |
|---|---|
| `recordingId` | Also the `meta.sessionId` of every log row written while the session was active: filter `logs` by it. |
| `startedAt` | Epoch ms of the recording start (same clock as `logs[].timestamp`). Frame time = `startedAt + frame.tMs`. |
| `framesIncluded` | `false` when the frame budget (100,000 frames per bundle) left this session's frames out; `summary` is still complete. The newest session always travels, cut to its first 100,000 frames if longer; older ones then travel whole while they fit. |
| `framesTruncated` | Present when only the first `kept` of `total` frames travel (`{kept, total}`). |
| `trace` | `null` when `framesIncluded` is false. Otherwise the `ddc-trace` v1 trace, anonymised: `header` (`startedAt: null`, `adapter: {}`) and `frames[]` = `{seq, tMs, dir, hex}`. `dir`: `tx` (command sent), `rx` (full reply up to the `>` prompt), `open`, `close`, `drain`. `hex` is the ASCII on the wire in hex: decode with `Buffer.from(hex, 'hex').toString('latin1')`. |
| `logSummary` | `{ total, byLevel, byTag }` of the log rows in this file with this `sessionId` (rows already exported earlier are not counted). |
| `summary` | Computed from the trace (`lib/trace_summary.ts`), below. |

### `sessions[].summary`

| Field | Meaning |
|---|---|
| `durationMs`, `frames`, `requests` | Last `tMs`; frame count; tx count. |
| `opens`, `closes`, `drains` | Link events. More than one `open` = reconnections inside one recording. |
| `commands` | Per command key: the tx without spaces/CR, with mode 01/02/09 and UDS `22` cut to service + first code (`010C1` and `010C0D11` → `010C`, `22102A102B` → `22102A`; `ATSH7E0`, `3E00` as sent): `n` requests, `ok` (positive reply: service + 0x40 present; any reply for `AT` commands), `noData` (`NO DATA`), `nrc` (`{"31": n}` from `7F <svc> <nrc>`, headers tolerated), `error` (ELM texts: `CAN ERROR`, `BUS INIT`, `UNABLE TO CONNECT`, `STOPPED`, `BUFFER FULL`, `RX ERROR`, `?`, `ERRxx`), `timeout` (tx with no rx before the next tx/close), `other` (reply with none of the above), `latMsP50`/`latMsMax` (tx→rx). Max 200 distinct keys; past that a request counts under its service bucket (`22*`, `01*`, `AT*`: the DID sweep lands in `22*`), so `droppedCommands` stays 0 (kept for older bundles, where it counted the uncounted). |
| `adapter` | From the wire, when present: `banner` (`ATZ`/`ATI` reply, e.g. `ELM327 v1.5`), `description` (`AT@1`), `protocol` (`ATDP`/`ATDPN`). |

## `logs[]`

`{ id, level, tag, message, meta, timestamp }`, `timestamp` epoch ms. `meta.sessionId` (recording id or `null`) and `meta.connection` (`idle`/`connecting`/`connected`/`error`) are on every row. Useful tags:

| Tag / message | Content |
|---|---|
| `readings` / `readings window` | SPEC 0064: what the user saw. One row per minute of reading: `windowStartMs`, `windowMs`, `refs` = per ref `{ n, ok, fail: {reason: n}, min, max, last, unit, latMsAvg, latMsMax }`. `reason`: error class, `UDSNegativeResponseError:0x31` for NRCs, `Elm327Error:<text>`, `CodeNotSupportedError` (flagged earlier in the session, not asked on the bus), `EcuSilentError` (ignition off). Max 64 refs per window (`droppedRefs`). Readings work without «Grabar sesiones». |
| `nav` / `screen` | Screen changes: `route` and up to 3 scalar `params`. |
| `sensor_reader` / `readCode failed` | Each failed read with `kind`, `code`, `ecu`, `mode`, `inCatalog`, `error`, `errorMessage`. |
| `global` | Uncaught errors and unhandled rejections, with `stack` (2,000 chars). |
| `copilot`, `connection_session`, `connection_flow`, `session_pipe`, `discovery*` | Lifecycle and decisions (`logDecision`: `rule`, `measured`, `threshold`, `result`). |
| `diagnostics_export` | Previous exports (`bytes`, ids) and context fields that failed. |

## Anonymisation

VIN (OBD `0902`, UDS `F190`/`F18C` replies in traces; any 17-char VIN-like string in logs/context; VIN-like ASCII inside `didSweep` hits, as `58` bytes) → `XXXXXXXXXXXXXXXXX`. MAC addresses → `[mac]`. No adapter name/address, no GPS. Timestamps are epoch ms (needed to line up traces and logs); `exportedAt` is day only.

## Size

Logs: up to 60,000 rows (an `elm327_io` row is ~280 bytes, other rows ~1.2 KB on average: measured on the 2026-12-17 bundle). Frames: up to 100,000 (~75 bytes each: the 44.5-minute recording 42 with 56,600 frames is 4.3 MB as a session entry), so a bundle with a long drive is around 8-15 MB. Trips: size per hour not measured yet (AC7 of SPEC 0080). The `bytes` of the previous export is in its `diagnostics_export` / `bundle written` log row.
