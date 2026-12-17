# SPEC 0080 — Long trips survive the export

Status: active 2026-12-17 · Estimated effort: M (1 day) · Depends on: 0064 (bundle v3), 0069 (trip logging), 0071 (bundle v5), 0078 (background trips), 0054 (structured logs)
Validation: /prompt-score 8/10 (clarity 9, specificity 9, context 9, actionability 8, scope 6), 2026-12-17. Split 2026-12-17 (user decision: fix the export first, then implement): fuel rate and trip consumption moved to SPEC 0081 (implemented the same day).

## Objective

Bundle `ddc-bundle-1797499807924.json` (2026-12-17, «Exportar todo» after a 44.5-minute drive on 2026-12-16, recording 42, 16:10-16:54) does not contain that drive in full. Only minutes 14-42 could be rebuilt, and only from `elm327_io` log rows. Four export defects caused the loss:

1. **Frame budget drops the newest, longest recording.** `diagnostics_export.ts:planFrameBudget` walks recordings newest first and *skips* any that does not fit in the remaining `MAX_BUNDLE_FRAMES` (50,000). Recording 42 had 56,600 frames, so it travelled without frames while two older ones (37: 10,950; 40: 28,700) took the budget.
2. **The log keeps ~30 min of driving.** `log_repository.ts:LOG_MAX_ROWS` = 20,000 rows, one `elm327_io` row per request. At the 14-15 req/s measured in recording 42, that is about 23 minutes; the bundle's logs started at 16:24:21, 14 minutes into the drive.
3. **«Exportar todo» does not include trip files.** The trip logger was running (64 refs per readings window, sweep at 20 %), but its `ddc-trip` file is only reachable from the trip card, one trip at a time.
4. **Command statistics cover 22 % of requests.** `lib/trace_summary.ts:MAX_SUMMARY_COMMANDS` = 200 literal commands; the sweep and the packed multi-DID requests create thousands of distinct strings, so recording 42 has `droppedCommands` 21,824 of 28,299 requests.


Secondary observations from the same bundle, kept for context: none of the 6 recordings since the previous export has a `close` frame (the process dies instead of closing the session), and the last frame batch (`FRAME_FLUSH_BATCH` 50, about 27 s) of recording 42 never reached SQLite.

## Design decisions

- **Newest recording always travels, truncated if needed.** Truncation keeps the *first* frames that fit, never a random sample, so the trace stays replayable; the entry says how many were dropped. Older recordings then use what is left, as today. The budget doubles to 100,000 frames (implementation: recording 42 as a session entry is 4.3 MB for 56,600 frames, so a 44-minute drive plus the two previous recordings fits whole).
- **Separate cap for IO rows.** Rather than a bigger single cap, `elm327_io` rows get their own cap sized for a long drive, and every other tag keeps 20,000. Implementation: 40,000 IO rows (about 45 min at 14.7 req/s), not the 75,000 drafted, after measuring an IO row at ~280 bytes in the bundle (75,000 rows = ~21 MB). The IO rows of a session whose whole trace travels repeat its tx/rx frames, so the bundle leaves them out (`scope.ioLogsInTrace`); the IO log then matters for sessions without frames or truncated ones. Rejected: dropping IO rows while a trip logs, because the IO log is the only raw view of what the adapter answered when frames are missing.
- **Trips go in the bundle as they are.** The bundle embeds the same `ddc-trip` objects the trip card exports (`trip_format.ts:encodeTripFile`), so one format and one decoder. «Exportar nuevo» carries trips finished or interrupted since the last export; «Exportar todo» carries the last `MAX_TRIPS` kept by retention.
- **Summary keyed by request shape.** Statistics are grouped by a normalized key, the tx without spaces as before but cut to service + first code for modes 01/02/09 and UDS 0x22 (`010C1` → `010C`, `22F40CF40D` → `22F40C`), so the count hint and packed extra codes no longer split keys. The sweep cannot be told apart from a scheduled DID read on the wire, so past the 200-key cap a request counts under its service bucket (`22*`, `01*`, `AT*`) instead of being dropped. Existing keys keep their old spelling, so old bundles and analysis scripts still read them.

## Requirements

- **RF1 — Frame budget** (`services/diagnostics_export.ts:planFrameBudget`): returns, per recording, how many frames travel. The newest recording gets `min(frameCount, budget)`; older ones are included whole if they fit, otherwise without frames (unchanged). A truncated entry has `framesIncluded: true`, `framesTruncated: { kept, total }`.
- **RF2 — Log retention** (`services/log_repository.ts:purgeOld`): two caps, `LOG_IO_MAX_ROWS` = 40,000 for `tag = 'elm327_io'` and `LOG_MAX_ROWS` = 20,000 for the rest, both after the existing 3-day rule. `getLogsAfter` export limit becomes the sum. Measure the row size on the car bundle and record the expected DB and bundle size in the SPEC closing notes (the bundle doc's «Size» section too).
- **RF3 — Trips in the bundle** (`services/diagnostics_export.ts`, bundle v6): top-level `trips[]` with `ddc-trip` objects, selected by a new cursor field `lastTripId` for «Exportar nuevo» and all kept trips for «Exportar todo». A trip still running is exported up to its last flushed chunk and does not advance the cursor (same rule as the active recording).
- **RF4 — Command statistics** (`lib/trace_summary.ts`): normalized keys and service buckets as in the design decisions; `droppedCommands` stays in the format (0 in practice). A trace like recording 40's (sweep over 2,000+ DIDs plus packed multi-DID reads; 9,952 dropped today) must summarize with `droppedCommands` 0.
- **RF5 — Frames flushed on background** (`services/app_startup.ts`): the existing non-active `AppState` hook also flushes the recording sink, so a process death after backgrounding loses no frame batch.

## Out of scope

- Closing the recording session cleanly on ignition off (needs its own design: when to close a session the user may resume).
- Logging `NO DATA` after ignition off at a lower rate (`elm327_connector` «response rejected by codec», already `info`).
- Consumption from MAP/speed-density for cars without a fuel-rate signal.
- Fuel rate in the fast tier and trip consumption: SPEC 0081.

## Acceptance criteria

1. [x] **AC1** `planFrameBudget`: newest recording larger than the budget is truncated to the budget, older ones get nothing; newest smaller than the budget is whole and older ones fill the rest as today. Oracles computed in the test.
2. [x] **AC2** `purgeOld`: IO rows and other rows are capped separately; the 3-day rule still applies first (unit test on the exact SQL and parameters). The same three statements run on a real SQLite with 104,000 IO rows, 26,000 other rows and 10 rows older than 3 days kept 40,000 IO and 20,000 other rows, the newest of each.
3. [x] **AC3** Bundle v6: `trips[]` present; «nuevo» carries only trips after the cursor; a running trip is included and does not move the cursor; `docs/DIAGNOSTICS_BUNDLE.md` documents v6.
4. [x] **AC4** `trace_summary`: `010C1` and `010C` share the key `010C`; a packed `22102A102B1010` counts under `22102A`; a synthetic trace with 2,000 distinct sweep DIDs and packed reads gives `droppedCommands` 0 and every request counted. Real data: the whole trace of recording 42 (`ddc-trace-42.jsonl`, 28,299 requests; the bundle reported 21,824 dropped) summarises with 28,299 counted, 0 dropped, 201 keys (`22*` 5,875).
5. [x] **AC5** `app_startup`: going non-active flushes logs and the recording sink once each.
6. [x] **AC6** Type-check, lint and the full mobile run green: 221 suites, 2,907 tests, 91.51 % statements, 86.6 % branches.
7. [ ] **AC7 — manual user verification:** after a drive of 40 min or more, «Exportar todo» contains the whole recording (or its first 100,000 frames), the IO log from the start of the drive, and the trip file.

## Scope reconciliation (§8)

Deterministic and implemented headless: RF1-RF5, AC1-AC6. AC7 needs the car.

## Affected files

- Changed: `services/diagnostics_export.ts` (+ test), `services/export_cursor_repository.ts` (+ test, `lastTripId`), `services/log_repository.ts` (+ test), `lib/trace_summary.ts` (+ test), `services/session_recording_repository.ts` (+ test, `flushActiveTraceSink`), `services/app_startup.ts` (+ test). `services/trip_repository.ts` unchanged (its `listTrips` is enough).
- Docs: `docs/DIAGNOSTICS_BUNDLE.md` (v6, size), `docs/TRIP_FORMAT.md` (unchanged format; note that bundles embed trips), `.claude/PROJECT_MAP.md`, `docs/index.html`.

## Closing notes (2026-12-17)

Headless part done; AC7 waits for a long drive and an «Exportar todo». The drafted 75,000 IO rows became 40,000 plus leaving out IO rows already covered by a whole trace, after measuring row sizes in the real bundle; the 2026-12-16 drive (56,600 frames) now travels whole with room for the two previous recordings.
