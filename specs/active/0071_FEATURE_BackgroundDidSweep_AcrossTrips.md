# SPEC 0071 — Background DID sweep across trips: auto-resume, bus sharing, compact progress

Status: active · Estimated effort: M (1-2 days) · Depends on: 0065 (exploratory DID sweep, per-chunk progress), 0069 (trip logger, tier scheduler), 0070 (throughput meter, `throughput` log rows), 0063 (read-only whitelist), 0064 (diagnostics bundle)

## Objective

Trips are short and variable (3 to 40 minutes). Today (verified in code, commit a2fff1f) the SPEC 0065 sweep only starts from Settings → «Opciones avanzadas» → «Exploración de centralitas», `components/DidSweepSection.tsx` cancels it when driving starts (unless co-pilot) and when the section unmounts, and the engine alone needs ~28 min at 0.12 s/request. So the sweep almost never finishes. Make it a background job that starts by itself on every connection, resumes from the stored `done_until`, takes only leftover bus capacity next to the trip logger and the live poller, and shows discovered vs pending per unit in a few lines.

## Requirements

- **RF1 Background runner** (`services/did_sweep_background.ts`, installed once from `App.tsx`). A setting «Explorar centralitas en segundo plano» (`app_meta` `did_sweep_background`, default on). When a session appears and stays for `SWEEP_START_DELAY_MS` (10 s: connect, quick read and link tuning settle first), the setting is on, the ECU is not silent, no hold is active and the plan has pending DIDs, it starts `startDidSweep` over every present unit in the configured order. It stops after the in-flight request on: link loss (`activeSession` null), ignition off (`device_store.ecuSilent`), a hold, the setting turned off. The next connection (or the ECU answering again) restarts it from `done_until` (the plan is rebuilt from `did_sweep_progress`). It runs while driving: it is service `22` only (plus the existing `10 03`/`3E`), so the SPEC 0063 whitelist is unchanged and no driving restriction applies.
- **RF2 Ignition-off guard.** The sweep does not go through `readCode`, so it never sees `EcuSilentError`. `SILENT_RUN` (8) consecutive `NO_RESPONSE` answers end the run as `silent`; those trailing no-responses are not persisted (a resume asks them again) and the background runner retries after `SILENT_RETRY_MS` (60 s) on the same connection.
- **RF3 Holds.** `holdBackgroundSweep(reason)` stops a running sweep, waits until it has stopped and returns the release; while any hold exists nothing starts. `runDiscovery` holds it for its whole duration (both rewrite `discovered_codes`, SPEC 0065 decision), replacing the «cancel it first» error in Settings. «Pausar» in the advanced screen is a `user` hold that lasts until «Reanudar» or the next connection.
- **RF4 Bus sharing** (pure `application/services/did_sweep_pacing.ts`, wired in `services/did_sweep_runner.ts:sweepPorts`). One more transport priority, `background`, below `live`: a queued trip/poller/alert operation always goes first. The sweep holds the transport mutex for a **per-unit burst** of DIDs (one header/filter switch per burst instead of per DID), then pauses. Bus context: `trip` (a trip is logging), `live` (another operation used the bus in the last 3 s), `idle`.
  - burst wall time ≤ `min(burstMaxMs, fastPeriod / 2)` (`trip`), ≤ `liveBurstMaxMs` 500 ms (`live`), ≤ 1,000 ms (`idle`); size = floor(budget / measured per-request latency EWMA), 1..16 (first burst of a run: 1 DID);
  - pause after a burst: `idle`/`live` → `SWEEP_DELAY_MS` (30 ms); `trip` → `busy × (1 − share) / share` with `SWEEP_TRIP_SHARE` = 0.2 (the sweep holds at most 20 % of the bus time, so it takes at most 20 % of the measured requests/s);
  - starvation guard: while a fast-tier trip signal is overdue by one period or more (`TripScheduler.maxLag(now, 'fast') ≥ 1`), the sweep pauses `guardPauseMs` (2 s) and checks again;
  - the lease is released before any sleep, back-off, chunk write and `10 03` (an `interactive` op: holding the lease there would deadlock).
- **RF5 Order** `orderSweepUnits(units, order, remaining)`: units in `DEFAULT_SWEEP_ORDER` (714, 710, 746, 713, 712, 715) first, then the rest by fewest pending DIDs, the engine 7E0 last unless the configured order names it. The order is stored in `app_meta` `did_sweep_order`; the advanced screen's «Primero» moves a unit to the front.
- **RF6 Progress view** (pure `lib/did_sweep_progress.ts`). Per unit, over its default plan (`defaultRangesFor`, identifying DIDs excluded): `planned`, `done` (union of progress rows inside the plan), `pct` = floor(done / planned × 100) (100 only when nothing is pending), hits found, state «Completada» (pct 100) / «En curso» (being swept now, or partly done) / «Pendiente» (nothing done) / «No presente» (progress stored for a unit the last discovery did not find). One-line summary `Exploración: Cuadro 100 % · Motor 34 %` (short unit names) on Home's connection area while there is something to show. `components/DidSweepSection.tsx` becomes: the toggle, a status line, one row per unit (label, %, hits, state) that expands to its hits (at most 12 + «y N más») and its per-range summary (partly done ranges and ranges with hits, at most 8 + count), and per unit «Primero» / «Reiniciar» (deletes that unit's progress; hits stay). Manual controls stay in the advanced screen: «Pausar»/«Reanudar», «Explorar ahora» (skips the start delay), the custom range form (hidden while driving: no text fields, P1-17).
- **RF7 Visibility.** The trip file's `scheduler` block gains `sweep: {share, requests, busyMs, rps}` (sweep requests during the trip; null when none ran; additive, still `ddc-trip` v1). `throughput` log rows gain `sweepRequests`/`sweepBusyMs`. Bundle `context.didSweep` keeps every hit and its `runs[].doneUntil` and adds `units: [{ecu, name, planned, done, pct, hits, state}]` and `background: {enabled, order, share}`; `BUNDLE_VERSION` 5.

## Out of scope

- A native Android background service (JS runs only with the app open; the trip's keep-awake covers the screen). App background/foreground needs nothing new: JS is suspended, the lease and timers resume with it.
- New services or decoding the hits (later SPECs), sweeping units discovery did not find.

## Acceptance criteria

- [x] AC1 `did_sweep_pacing.test.ts`: burst sizes per context (fast period bound, 1..16, first burst 1), pause = 20 % share under `trip`, `SWEEP_DELAY_MS` otherwise, starvation guard; share computed over a simulated sequence stays ≤ 20 %.
- [x] AC2 `did_sweep_plan.test.ts`: `orderSweepUnits` (default order, rest by pending ascending, engine last, configured order wins, unknown names ignored).
- [x] AC3 `did_sweep_progress.test.ts`: planned/done/pct per unit (oracles computed from the range table, §14), floor rule, states, summary line, overlapping custom progress does not exceed 100.
- [x] AC4 `did_sweep_service.test.ts`: silent run ends the sweep without persisting the trailing no-responses; the lease is released before persist, back-off and 10 03 (call log).
- [x] AC5 `did_sweep_background.test.ts`: auto-start after the delay on connect, nothing when off/held/silent/nothing pending, stop on link loss and on ECU silent, resume on reconnect from `done_until` without a DID sent twice, hold waits for the stop, no timer left after uninstall.
- [x] AC6 `simulated_background_sweep.test.ts` (virtual clock, `SIM:vag_gateway`, 100 ms per exchange): a 3-minute trip with the trip logger and the sweep sharing the bus, then a reconnect and a second trip that resumes; the sweep's bus share ≤ 20 % + one burst, fast-tier signals/s within 25 % of the same trip without the sweep, the second trip continues from `done_until`; reports DIDs/min.
- [x] AC7 `DidSweepSection`/summary line component tests: rows with %, state words, expand, «Pausar»/«Reanudar», «Reiniciar», «Primero».
- [x] AC8 Bundle `units`/`background`, trip `scheduler.sweep`; `check.ps1` green.
- [ ] AC9 Real car: units completing across short trips, measured sweep DIDs/min — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF7, AC1-AC8. Requires hardware (deferred to the user): AC9.

## Affected files (from `.claude/PROJECT_MAP.md`)

New `application/services/did_sweep_pacing.ts`, `services/did_sweep_background.ts`, `services/did_sweep_settings.ts`, `lib/did_sweep_progress.ts`, `components/SweepSummaryLine.tsx`; `application/services/did_sweep_service.ts`, `application/services/did_sweep_plan.ts`, `config/did_sweep_ranges.ts`, `services/did_sweep_runner.ts`, `services/did_sweep_repository.ts` (reset a unit, overview), `services/sensor_reader.ts` (`background` priority, last foreground op), `services/throughput_log.ts`, `services/discovery_runner.ts` (hold), `lib/trip_scheduler.ts` (`maxLag`), `services/trip_logger.ts` + `services/trip_service.ts` (fast lag, `scheduler.sweep`), `lib/trip_format.ts`, `lib/did_sweep_format.ts`, `services/bundle_context.ts`, `services/diagnostics_export.ts`, `store/did_sweep_store.ts`, `components/DidSweepSection.tsx`, `screens/SettingsScreen.tsx`, `screens/HomeScreen.tsx`, `App.tsx`, docs (`DIAGNOSTICS_BUNDLE.md`, `TRIP_FORMAT.md`, `COVERAGE.md`, `index.html`), `.claude/PROJECT_MAP.md`. Callers of `enqueueTransportOp`/`TransportPriority` and of `sweepPorts`/`startDidSweep`/`toBundleDidSweep` grepped (§35, §44).

Prompt-score (`/prompt-score`, 2026-12-07): Clarity 9 · Specificity 9 · Context 9 · Actionability 8 · Scope 6 (runner, pacing, UI and bundle in one SPEC; the UI part is small on purpose because the UI redesign may move it) → **8.2/10 PASS**

## Closing notes (2026-12-07)

Implemented headless; AC9 (real car) stays open, so the SPEC remains in `active/` (§8). Deviations from the text above:

- AC1: the first burst is 2 DIDs, not 1 (one request measures the header switch, the next the steady latency). Steady latency and switch cost are measured apart, and under `trip` the sweep is charged the switch back to the trip's header; bursts are capped at 75 % of the fast-tier period and 1.5 s (`SWEEP_PACING`).
- AC6: "fast-tier signals/s within 25 %" became two checks: trip signals/s ≥ (1 − share − 0.05) × the same trip without the sweep, and the p95 gap between fast samples grows by less than one fast period. Simulated (100 ms/exchange): 23.5 signals/s without the sweep, 22.5 and 19.2 with it; sweep 21 and 37 DIDs/min during the two trips, share 0.12-0.13; 584 DIDs/min with no trip.
- The trip logger subtracts the sweep's bus time from its own read-time meter (`services/sweep_bus_stats.ts`); without it the meter read the sweep as a slow link, stretched every period and left the bus ~40 % idle.
- Silent guard (code review): 8 NO_RESPONSE in a row end a run as `silent`; that unit is deferred to the end, and if it is silent again after another unit answered it is treated as a quiet unit whose NO_RESPONSE are recorded, so one mute unit cannot block the rest. A direct session swap also stops the run.
- Expected completion on the car (model, not measured; 0.12 s/request): with no trip logging, Cuadro (714, 1,662 DIDs) in about 4-5 min, the engine (13,950) in 30-40 min; with a trip logging (~50 DIDs/min at a 3 s fast period) Cuadro needs about 3-4 ten-minute trips and the engine about 28. AC9 measures the real rate (`throughput` rows `sweepRequests`, trip `scheduler.sweep`).
