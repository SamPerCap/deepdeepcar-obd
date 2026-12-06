# SPEC 0064 — Diagnostics bundle v3: full capture for real-car analysis

Status: active (partial: AC7 pending manual verification on the phone) · Estimated effort: M (1 day) · Depends on: SPEC 0044 (recording), SPEC 0054 (structured logs, bundle v1/v2)

## Objective

The exported `ddc-bundle-*.json` is the only window Claude has into what the app does on the real car. Today (v2) it carries anonymised logs and ONE trace (the latest non-empty recording). Analyses have had to decode raw ELM327 frames by hand because decoded values, discovery results, per-command outcomes and app context were missing. v3 makes the bundle self-describing so a reader can answer "which sensors were read, with what value, which ones the ECU rejected and why, on what adapter/firmware/phone" without hand-decoding.

## Audit of v2 (verified in code, 2026-12-06)

| Captured | Not captured |
|---|---|
| `app_logs` rows after the export cursor (level/tag/message/meta/timestamp; meta carries `sessionId` = recording id + connection phase), anonymised | Every recording but the latest (a day with 3 drives exports 1) |
| Latest non-empty recording: tx/rx/open/close/drain frames with relative `tMs`, VIN/MAC masked | Any per-session summary (requests, ok/NRC/NO DATA/timeout per command, latency) |
| `appVersion`, `exportedAt` (day), `scope` (incremental cursor) | Context: phone model/Android version, settings (recording, demo, copilot), pinned widgets, catalog sizes |
| `readCode failed` warnings (code, ecu, mode, error) | Discovery result (`discovered_codes`: supported / rejected DIDs per ECU with NRC) |
| Uncaught errors with stack (`global`) | Decoded readings the user saw (values only exist on screen) |
| Copilot toggles (`copilot`) | Screen navigation; adapter firmware without hand-decoding the ATZ banner |

## Requirements

- **RF1 All new recordings.** The bundle carries every non-empty recording newer than the cursor (`'new'`) or every retained one (`'all'`), oldest first, each as a `sessions[]` entry `{ recordingId, startedAt, summary, logSummary, framesIncluded, trace }`. Frames are included newest-first until `MAX_BUNDLE_FRAMES` (50,000 frames, measured budget, RF7); older sessions beyond the budget keep their `summary` with `framesIncluded: false, trace: null`. Recordings are loaded one at a time (peak memory = one recording). The cursor advances to the highest recording id included (with or without frames).
- **RF2 Session summary (pure).** `lib/trace_summary.ts:summarizeTrace(trace)` → duration, frame counts, `requests`, per-command stats `{ n, ok, noData, nrc: {"31": n}, error: {"CAN ERROR": n}, timeout, other, latMsP50, latMsMax }` (command = normalised tx text, capped at 200 distinct), link events (open/close/drain), and `adapter` (`banner` from ATZ/ATI, `description` from AT@1, `protocol` from ATDP/ATDPN) when present. A tx with no rx before the next tx/close is a timeout. NRC = `7F <svc> <nrc>` for the request's service byte, positive = `svc + 0x40` present.
- **RF3 Log summary per session.** `logSummary` = counts by level and by tag of the bundle logs whose `meta.sessionId` equals the recording id.
- **RF4 Context block.** `context = { device: { os, osVersion, manufacturer, model, androidRelease }, settings: { recordingEnabled, demoMode, copilot }, pinnedWidgets, catalog: { obdStandard, obdb, vag } (entry counts), discovery: [per (vehicleId, ecu): { lastSeenAt, counts: {kind: {status: n}}, supported: ids, rejected: [{ kind, id, status, nrc }] }] }`. Pure `lib/discovery_summary.ts:summarizeDiscovery(rows)`. Each source fails independently (logged, field null): the export never fails because of context. No device serial, fingerprint, or name.
- **RF5 Readings windows.** `services/reading_sampler.ts:sampleReading(key, outcome)` is called by `sensor_reader.readCode` on every success and failure (with latency). Pure accumulator `lib/reading_window.ts` aggregates per ref over `READING_WINDOW_MS` (60 s): `{ n, ok, fail: {reason: n}, min, max, last, unit, latMsAvg, latMsMax }` (max 64 refs per window). A closed window is emitted as ONE log row (`logInfo('readings', 'readings window', { windowStartMs, windowMs, refs })`): ~60 rows per driving hour, no DB write per reading, no timer (the window closes on the next sample after it expires, on a `sessionId` change, and on export via `flushReadingWindow()`).
- **RF6 Navigation events.** `App.tsx` `NavigationContainer.onStateChange` logs `logInfo('nav', 'screen', { route, params })` when the active route changes (pure `lib/nav_log.ts:activeRoute(state)`; params only when scalar, max 3).
- **RF7 Format and size.** `BUNDLE_VERSION = 3`; field-by-field documentation in `docs/DIAGNOSTICS_BUNDLE.md`. Size budget, measured in a test: a frame serialises to ~60-90 bytes, so 50,000 frames ≈ 4-5 MB, plus 20,000 log rows (current retention, unchanged). No gzip (no zlib in the bundle without a new native dependency; JSON is what the reader consumes).
- **RF8 Anonymisation unchanged.** Traces through `anonymizeTrace`, logs and the context through the recursive log anonymiser (VIN/MAC). `startedAt` of a session is epoch ms (log rows already carry epoch timestamps; it adds no new class of data). No location.

## Out of scope

- Adding ATI/AT@1 to the ELM327 init sequence (`elm327_device_connector.ts` is being changed by SPEC 0061); the banner comes from the trace when recording is on, and `context.settings.recordingEnabled` tells the reader why it may be missing.
- Git sha at runtime (needs a build-time constant; not wired today), BLE RSSI/MTU, gzip.
- Widget pin/unpin and settings-change events beyond what is already logged.

## Acceptance criteria

- [x] AC1 `summarizeTrace`: ok / NO DATA / NRC 31 with ATH1 headers / timeout / CAN ERROR / AT banner and protocol, latency p50/max (oracle computed programmatically).
- [x] AC2 `summarizeDiscovery`: counts per kind/status, supported list, rejected with NRC, grouped per (vehicle, ecu).
- [x] AC3 `reading_window`: aggregates min/max/last/latency, fail reasons, closes after 60 s, 64-ref cap, flush returns null when empty.
- [x] AC4 `selectSessionsForExport` / builder: all new non-empty recordings, chronological, frame budget drops frames of the oldest first, cursor = highest included id; `logSummary` per session; context and logs anonymised (VIN/MAC absent from the JSON).
- [x] AC5 `activeRoute`: nested navigator state → leaf route, scalar params only.
- [x] AC6 `scripts/check.ps1` green.
- [ ] AC7 Export on the real phone after a drive and read back by Claude — **manual user verification**.

## Scope reconciliation

Deterministic (tests): RF1-RF8, AC1-AC6. Requires the car/phone: AC7.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 8 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-12-06)

Implemented headless. Verification: `scripts/check.ps1` green on HEAD + this change alone (156 suites, 2007 tests, statements 90.8 %). In the shared checkout with SPEC 0061 in progress: type-check green, all mobile tests green (161 suites, 2061 tests, statements 90.9 %), lint red only in 0061's `unit_identification.ts`. The readings sampler hooks `sensor_reader.readCode`; navigation logs from `App.tsx`. AC7 (export after a real drive) is a manual user step.
