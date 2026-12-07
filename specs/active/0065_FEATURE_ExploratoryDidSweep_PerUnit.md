# SPEC 0065 — Exploratory DID sweep per present unit (read-only, resumable, raw capture)

Status: active · Estimated effort: M (2 days) · Depends on: 0061 (units present, per-unit addressing with flow control), 0057 (per-ECU sessions, extended-session retry), 0064 (diagnostics bundle v3) · Research: `docs/research/2026-12-06_max_coverage.md` §0, §6, §7, §8 · Siblings: 0066 (mode 01/09 multi-signal), 0067 (DID + identification catalog additions)

## Objective

Find every DID each control unit of this car answers, so unknown values can be reverse-engineered from exports instead of guessed. Today discovery probes 7E0 `0000-00FF` plus catalog DIDs, and gateway units get presence only. The 2023 Ibiza 6F in OBDb answered 131 engine DIDs and many on other units; ours has never been asked. Add a user-started, rate-limited, cancelable and resumable sweep of configurable `22 xxxx` ranges per present unit, keep every positive answer raw, and export it in the diagnostics bundle. Read-only: the sweep sends `22` (and the existing `3E`/`10 03` session handling) and nothing else.

## Findings (sources in the research note)

1. Our car: the 0000-00FF sweep on 7E0 took 779 requests, latency p50 112 ms, p90 143 ms, max 241 ms; 770 × NRC 0x31, 6 × NRC 0x22, 3 positive (`00FF`, 11 bytes, meaning unknown). A 256-DID range costs ≈ 30 s; a full 0000-FFFF on one unit ≈ 2 h.
2. DID ranges VAG uses per unit (OBDb, 10 VAG signalsets): engine 10xx-1Bxx, 20xx-2Cxx, 38xx-46xx, 4Exx-58xx, F4xx; cluster 10xx/20xx/22xx/26xx; gateway 12xx/15xx/22xx/2Axx/4Fxx/55xx; HVAC 08xx/26xx/27xx/42xx/48xx/4Exx; ABS 03xx/18xx/20xx/2Bxx; steering 18xx; airbag 23xx; BCM 19xx; infotainment 18xx; telematics 08xx/24xx; identification F180-F1FF and 0400-04FF/0600-06FF (VW_Flash) on every unit.
3. `discovered_codes` (`db/schema.ts`) keeps `status`, `nrc`, `payload_length`, `sample_bytes` per `(vehicle, ecu, kind, id)`; `UdsDidScanner.scanIds` probes a DID list; `CodeDiscoveryService.persistPresence` stores presence-only reports for gateway units (0061); `lib/discovery_summary.ts:summarizeDiscovery` feeds `context.discovery[]` of the bundle (0064).
4. NRC 0x22/0x7F on a range may lift in 10 03 (0057 rule); 0x33 is final (no SecurityAccess). NRC 0x21 = busy, back off. Positive answers longer than 7 bytes need the 0061 flow control (`AdapterUnsupportedError` otherwise).

## Requirements

- **RF1 Range plan.** `config/did_sweep_ranges.ts`: `DEFAULT_SWEEP_RANGES: Record<ecu, Array<{start, end}>>` from Finding 2 at 0x100 granularity (e.g. 7E0: `1000-1BFF`, `2000-2CFF`, `3800-46FF`, `4E00-58FF`, `F400-F4FF`; 714: `1000-10FF`, `2000-20FF`, `2200-22FF`, `2600-26FF`; …) plus `F180-F1FF`, `0400-04FF`, `0600-06FF` for every unit. Pure `planSweep(units, ranges, done)` → ordered list of `{ecu, start, end}` chunks of 256 DIDs, skipping DIDs already persisted as answered (any status) in a previous run unless `rescan`. A "custom range" (ecu + hex start/end, max 0x1000 DIDs per entry) can be added from the UI. Excluded always: `F18C`, `F17C`, `F190` (identifying; read elsewhere or never).
- **RF2 Runner.** `application/services/did_sweep_service.ts:runDidSweep(ports, plan, opts)`: one `22 xxxx` per mutex op at `live` priority (yields to `interactive`/`alert`, P1-4); `opts.delayMs` (default 30) between requests; on NRC 0x21 or 3 consecutive timeouts, wait 1 s and retry once, then mark the DID `ERROR`. Classification per DID: positive → `SUPPORTED` with full raw bytes; NRC → status per the existing mapping (`0x31` NOT_SUPPORTED, `0x33` LOCKED, `0x22/0x7F/0x7E` protected) + NRC byte; NO DATA → `NO_RESPONSE`. After a chunk, if ≥ 1 protected NRC was seen and the unit accepted 10 03 before, re-probe those DIDs once in 10 03 (reuse `extended_session_retry.ts`); never send `27`. `AdapterUnsupportedError` on a unit = skip that unit, log once.
- **RF3 Cancel and resume.** `AbortSignal` stops after the in-flight request. Progress is persisted after every chunk in a new table `did_sweep_progress (vehicle_id, ecu, start, end, done_until, started_at, updated_at)` (next free migration at implementation time; 0062/0063 may add one first). Starting again continues from `done_until`. A link loss = cancel (supervisor `cancelPendingTransportOps`), resumable later. While driving (`useDrivingRestricted`) the sweep cannot start and pauses if it starts driving, unless co-pilot mode (0060).
- **RF4 Raw storage.** Every positive answer is stored in full (not truncated) in a new table `did_sweep_hits (vehicle_id, ecu, did, bytes_hex, length, session '01'|'03', first_seen_at, last_seen_at)`; per chunk, NRC statistics `did_sweep_chunks (vehicle_id, ecu, start, end, n, positive, nrc_counts_json, no_response, errors, duration_ms)`. Hits are also merged into `discovered_codes` (`mergeCodes`, never downgrades) so they appear in «Sensores» as unidentified codes of that unit. No catalog identification beyond what exists (unknown DIDs show raw hex).
- **RF5 Bundle.** `services/bundle_context.ts` adds `context.didSweep = { runs: [{ecu, start, end, doneUntil, startedAt, updatedAt}], chunks: [...], hits: [{ecu, did, hex, length, session}] }` (all hits, no cap; at 0.12 s/request a run cannot exceed a few thousand hits). `docs/DIAGNOSTICS_BUNDLE.md` documents it; `BUNDLE_VERSION` bumps to 4. Hits of identification DIDs pass through `anonymizeValue` (17-char VIN-like strings masked); `F18C`/`F17C`/`F190` are never present (RF1).
- **RF6 UI.** Settings → «Opciones avanzadas» → «Exploración de centralitas»: list of present units with planned DIDs, estimated time (`requests × 0.12 s`, labelled as an estimate), checkboxes per unit, «Explorar» / «Cancelar» / «Continuar», a progress bar per unit (`done/total`, hits so far, current DID), and a summary per chunk («0x1100-0x11FF: 12 respuestas, 240 no compatibles, 4 protegidos»). Spanish UI text; no jargon outside this advanced screen.
- **RF7 Simulator.** `vag_gateway` scenario: 7E0 answers `22 00FF` (11 bytes) and `22 1146` (multi-frame), NRC 0x22 on `22 1150` until 10 03, 0x31 elsewhere; 714 answers `22 2203`; option `busyEvery: n` returns NRC 0x21 every n requests.

## Out of scope

- Any service other than `22`, `3E`, `10 01/03`: no `27`, `2C` (dynamic DIDs), `23`, `2E`, `31`, `2F`, `14` (research §8).
- Decoding the found DIDs (a later SPEC catalogs what answered; 0067 covers the already-known ones).
- 29-bit units, units 0061 did not find, mode 01/09 sweeps (bitmaps already enumerate them).
- Background sweeps without the user pressing «Explorar».

## Acceptance criteria

- [x] AC1 `planSweep` table test: default ranges per unit, chunking at 256, custom range bounds (rejects > 0x1000 and inverted ranges), identifying DIDs excluded, already-done DIDs skipped unless `rescan`.
- [x] AC2 Runner with a fake port: positive/NRC 31/33/22/21/NO DATA/timeout classified as RF2; NRC 0x21 back-off + single retry; protected DIDs re-probed once in 10 03; no request outside `22`/`3E`/`10` ever reaches the port (asserted on the call log).
- [x] AC3 Cancel mid-chunk stops after the in-flight request; resume continues from `done_until` with no DID sent twice (call log).
- [x] AC4 Raw storage: a multi-frame positive answer stored in full in `did_sweep_hits`, merged into `discovered_codes` without downgrading an existing SUPPORTED code.
- [x] AC5 Bundle v4: `context.didSweep` present with runs/chunks/hits; doc updated; anonymisation of a VIN-like hit tested.
- [x] AC6 Simulator end to end: sweep 7E0 `0000-01FF` + `1100-11FF` and 714 `2200-22FF` finds `00FF`, `1146`, `1150` (after 10 03) and `2203@714`; progress UI shows per-unit counts.
- [x] AC7 Driving: start blocked while driving without co-pilot; a running sweep pauses when driving starts.
- [ ] AC8 Real car: run the default plan on every present unit, export the bundle; report hits per unit and the measured requests/s — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF7, AC1-AC7. Requires hardware (deferred to the user): AC8. If the Vgate cannot do flow control, multi-frame hits are recorded as `ERROR` with `AdapterUnsupportedError` and the length of the first frame.

## Affected files (from `.claude/PROJECT_MAP.md`)

New `config/did_sweep_ranges.ts`, `application/services/did_sweep_service.ts`, `services/did_sweep_runner.ts` (mutex, persistence), `services/did_sweep_repository.ts`, `components/DidSweepSection.tsx`; `db/migrations.ts` + `db/schema.ts` (three tables), `application/services/code_discovery_service.ts` / `code_merge.ts` (merge hits), `application/services/extended_session_retry.ts` (reuse), `services/bundle_context.ts`, `services/diagnostics_export.ts` (`BUNDLE_VERSION`), `docs/DIAGNOSTICS_BUNDLE.md`, `screens/SettingsScreen.tsx`, `infrastructure/simulation/simulated_ecu_pipe.ts`, `docs/COVERAGE.md` (rows found by the sweep move from «unknown»), tests next to each. Grep callers of `mergeCodes` and `summarizeDiscovery` (§35).

Prompt-score (`/prompt-score`, 2026-12-06): Clarity 9 · Specificity 9 · Context 9 · Actionability 8 · Scope 6 (one feature but three tables, runner, UI and bundle v4; split RF6 UI into its own SPEC if it grows) → **8.2/10 PASS**

## Closing notes (2026-12-07)

Implemented headless + simulator (AC1-AC7 by tests: `did_sweep_plan`, `did_sweep_record`, `did_sweep_service`, `did_sweep_format`, `did_sweep_runner`, `DidSweepSection`, `simulated_did_sweep`); AC8 (real car) pending manual user verification. Deviations: the sweep pauses when the Settings section unmounts (documented in the map decisions), 10 03 is attempted once per unit and run, only positive answers are merged into `discovered_codes`, and discovery and the sweep cannot run together.
