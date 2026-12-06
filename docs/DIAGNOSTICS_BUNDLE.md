# Diagnostics bundle format (`ddc-bundle` v3)

The JSON file the app writes from Logs → «Exportar nuevo» / «Exportar todo» (`ddc-bundle-<epochMs>.json`). It is the only view of what the app did on the real car, so this page says what every field means and how to use it. Producer: `packages/mobile/src/services/diagnostics_export.ts:exportDiagnosticsBundle` (SPEC 0064; v1/v2: SPEC 0054).

## Top level

| Field | Meaning |
|---|---|
| `format` | Always `"ddc-bundle"`. |
| `version` | `3`. v2 had a single `trace` instead of `sessions` and no `context`. |
| `exportedAt` | Day only (`YYYY-MM-DD`). |
| `appVersion` | `app.json` `expo.version`. There is no git sha at runtime. |
| `scope` | Which slice this file holds (below). |
| `context` | App/phone/settings/discovery at export time (below). `null` only if collection itself failed. |
| `sessions` | One entry per recorded connection session, oldest first (below). |
| `logs` | `app_logs` rows, oldest first (below). |

## `scope`

| Field | Meaning |
|---|---|
| `mode` | `"new"`: only what the previous export did not carry. `"all"`: everything still retained. |
| `sinceLogId` | Logs with `id` strictly greater than this. `0` = from the oldest retained. |
| `untilLogId` | Highest log `id` in the file; `null` when there are no logs. |
| `recordingIds` | The `sessions[].recordingId` values, in order. |

The export cursor advances to `untilLogId` and to the highest recording id, except the recording still in progress, which the next `"new"` export carries again, complete. Retention: logs 3 days / 20,000 rows; recordings: the 20 most recent.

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

## `sessions[]`

One per non-empty recording (a recording = one connection with «Grabar sesiones» on; failed connects leave no frames and are skipped).

| Field | Meaning |
|---|---|
| `recordingId` | Also the `meta.sessionId` of every log row written while the session was active: filter `logs` by it. |
| `startedAt` | Epoch ms of the recording start (same clock as `logs[].timestamp`). Frame time = `startedAt + frame.tMs`. |
| `framesIncluded` | `false` when the frame budget (50,000 frames per bundle, newest sessions first) left this session's frames out; `summary` is still complete. |
| `trace` | `null` when `framesIncluded` is false. Otherwise the `ddc-trace` v1 trace, anonymised: `header` (`startedAt: null`, `adapter: {}`) and `frames[]` = `{seq, tMs, dir, hex}`. `dir`: `tx` (command sent), `rx` (full reply up to the `>` prompt), `open`, `close`, `drain`. `hex` is the ASCII on the wire in hex: decode with `Buffer.from(hex, 'hex').toString('latin1')`. |
| `logSummary` | `{ total, byLevel, byTag }` of the log rows in this file with this `sessionId` (rows already exported earlier are not counted). |
| `summary` | Computed from the trace (`lib/trace_summary.ts`), below. |

### `sessions[].summary`

| Field | Meaning |
|---|---|
| `durationMs`, `frames`, `requests` | Last `tMs`; frame count; tx count. |
| `opens`, `closes`, `drains` | Link events. More than one `open` = reconnections inside one recording. |
| `commands` | Per command (tx text without spaces/CR, e.g. `010C`, `22F190`, `ATSH7E0`): `n` requests, `ok` (positive reply: service + 0x40 present; any reply for `AT` commands), `noData` (`NO DATA`), `nrc` (`{"31": n}` from `7F <svc> <nrc>`, headers tolerated), `error` (ELM texts: `CAN ERROR`, `BUS INIT`, `UNABLE TO CONNECT`, `STOPPED`, `BUFFER FULL`, `RX ERROR`, `?`, `ERRxx`), `timeout` (tx with no rx before the next tx/close), `other` (reply with none of the above), `latMsP50`/`latMsMax` (tx→rx). Max 200 distinct commands; the overflow counts in `droppedCommands`. |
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

VIN (OBD `0902`, UDS `F190`/`F18C` replies in traces; any 17-char VIN-like string in logs/context) → `XXXXXXXXXXXXXXXXX`. MAC addresses → `[mac]`. No adapter name/address, no GPS. Timestamps are epoch ms (needed to line up traces and logs); `exportedAt` is day only.

## Size

Logs: up to 20,000 rows. Frames: up to 50,000 (~60-110 bytes each serialised, so at most ~5 MB). The `bytes` of the previous export is in its `diagnostics_export` / `bundle written` log row.
