# SPEC 0083 — Study trip: read a few unknown codes often, next to known signals

Status: active 2026-12-22 · Estimated effort: M (about two days) · Depends on: 0069 (trip logging), 0071 (background sweep), 0082 (critical signals)
Validation: /prompt-score 8/10 (2026-12-22).

## Objective

Find out what the unknown codes of the car are by comparing their values with signals we already know. The ECU code dictionary (`docs/ecu_codes.json`) has 454 codes that answer without a confirmed or probable meaning (343 engine, 78 cluster, 33 gateway). 403 of them hold a number of 1 to 4 bytes, and 165 of those changed value in trips 11 and 12.

A normal trip cannot identify them, because it spreads the link over 500 signals. Over trips 11 and 12 (61 min together) most unknown codes were read 3 times in total. Comparing those reads gave 15 probable meanings, mostly clocks, distances and temperatures. Pressures, torques and angles need many more reads, each with rpm and load read at almost the same moment.

A **study trip** reads only a small group of unknown codes plus the reference signals, and moves to the next group once each code has enough reads.

## Why the current scheduler is not enough

Simulated on 2026-12-22 with the real `TripScheduler` (10 min; 12 study codes in the fast tier, 3 fast references, 6 medium references, speed and fuel rate critical):

| Signals/s | Reads per code | Longest gap per code | Distance to the nearest rpm read (median / max) |
|---|---|---|---|
| 1.3 | 14 | 49 s | 14.5 s / 37.6 s |
| 2.0 | 21 | 32 s | 10.1 s / 14.2 s |
| 3.0 | 40 | 16 s | 5.0 s / 7.5 s |

rpm changes completely in 10 s, so those pairs are useless for fast signals. The references must be read right beside the study codes, and speed and fuel rate must take less than half the budget.

## Design decisions

- **Study block.** The unit of reading is a fixed block: `PID:0C` (rpm), `PID:0B` (manifold pressure), then up to 4 study codes of one header. A study code is therefore at most 5 reads away from its references.
- **Critical signals every 5 s in a study trip**, not every 2 s. The consumption integral bridges gaps up to 20 s, so distance and litres still work.
- **Slow references** (coolant `PID:05`, oil `DID:11BD`, intake air `PID:0F`, load `PID:04`, rail pressure `PID:23`, voltage `PID:42`, fuel `DID:14B4`) go in the medium tier. Any the car does not offer is left out.
- **Groups of 12, 40 reads per code.** When every code of the group has 40 reads or was skipped, the next group starts in the same trip. Expected yield, by arithmetic and to be checked by AC1: about 23 reads per code in 10 min at 1.3 signals/s and 43 at 2.0, so a 40-minute trip covers 2 to 4 groups (roughly 28 to 52 codes).
- **Which codes first.** Codes that changed in a stored trip, then codes never judged, then codes that never changed. Within each class, the least studied first, then discovery order. Nothing about this particular car is bundled in the app.
- **Only reads.** Only codes that already answered in the discovery, with service 0x22. No new request types.
- **The analysis runs on the PC**, not on the phone: it is exploratory and its results are reviewed by hand before they enter `scripts/ecu_hypotheses.json`.

## Requirements

- **RF1 — Candidates and groups** (new `lib/study_plan.ts`, pure): from the trip signals, take the DIDs with `decode === null` and 1 to 4 bytes. Order them as decided above and return groups of 12. Codes of one header stay together inside a group.
- **RF2 — Study scheduler** (new `lib/study_scheduler.ts`, pure, same `next` / `markRead` / `skip` / `unskipAll` surface the logger uses): emits critical reads, study blocks and medium references. It rotates to the next group on 40 reads per code. A code that fails 3 times in a row is dropped from its group, so it cannot block the rotation.
- **RF3 — Logger mode** (`services/trip_logger.ts:start`, `services/trip_service.ts:startTrip`): `mode: 'normal' | 'study'`. A study trip declares all its candidates in `signals[]`, so the indexes stay fixed, and logs a `study_group` event `{group, refs}` at each rotation. `unskipAll` after a reconnect does not bring back codes of other groups.
- **RF4 — Background sweep paused** during a study trip (`services/sweep_bus_context.ts`). In trip 11 it held the bus 242 s of 2,418 s. It resumes when the trip ends.
- **RF5 — Study record** (app_meta key `study_codes`, JSON, no schema migration): per ref, total reads and whether it ever changed. It is updated when a study trip ends and seeded once from the stored trips. A corrupt value is treated as empty.
- **RF6 — UI** (`components/TripLogCard.tsx`): before starting, a choice between «Normal» and «Investigar códigos», with one line explaining it: «Lee pocos códigos desconocidos muchas veces, para averiguar qué miden.» While studying: «Grupo 2 · 24 códigos estudiados · quedan 141». The choice is not remembered: the next trip is normal again. It is hidden when there are no candidates.
- **RF7 — Trip format** (`lib/trip_format.ts`, `docs/TRIP_FORMAT.md`; additive, still version 1): `scheduler.study {groupSize, targetReads, groups: [{refs, startMs, endMs}]}`; absent or null in a normal trip.
- **RF8 — Analysis script** (new `scripts/identify_codes.py`): takes one or more trip files and prints candidate meanings per code. No value from a trip is written to the repository.
  - Pairs each study read with the references interpolated at the same instant, and only when the reads around it are at most 10 s apart (60 s for temperatures).
  - Tests the usual VAG formulas and a free linear fit, as big-endian signed and unsigned numbers.
  - Fits on half of the data and scores on the other half.
  - Runs the same search on shuffled values 100 times and reports only matches that beat every shuffled run.

## Acceptance criteria

1. [x] **AC1** Simulation of `StudyScheduler` at 1.3 and 2.0 signals/s, epoch clock, 60 candidates (45 engine, 15 on `@714`), 40 min. Every study read has a rpm read within 5 reads. Each code of a finished group has at least 40 reads. At least 2 groups finish at 1.3 and at least 3 at 2.0. The longest gap of `PID:0D` and `DID:113F` is at most 15 s.
2. [x] **AC2** The same read pattern with the clock at 0 (§ SPEC 0082 AC2).
3. [x] **AC3** `study_plan`: order, group size, header grouping and exclusions (PIDs, catalogued codes, payloads over 4 bytes, `F100-F1FF`). With no candidates it returns no groups.
4. [x] **AC4** Rotation: a group with a code that always fails still finishes. A reconnect keeps the active group and its read counts.
5. [x] **AC5** Logger in study mode: `study_group` events, `scheduler.study` in the exported file, sweep paused during the trip and resumed after stop, idle stop and loop error. A normal trip gives the same file as before.
6. [x] **AC6** The study record survives a restart, is seeded once from stored trips and tolerates a corrupt value.
7. [x] **AC7** Analysis script on a synthetic trip: it finds a planted linear copy of rpm, a planted temperature (`X * 0.75 - 48`) and a signed copy of a reference. It reports nothing for a random walk, a constant, a counter and a code with two reads.
8. [x] **AC8** Card: the choice, the progress line, and hidden without candidates. Type-check, lint and the full mobile run green, with counts from the real run.
9. [ ] **AC9 — manual user verification:** one real drive of 20 minutes or more in study mode. The exported file has at least one finished group, and the analysis of that file is reviewed with the user.

## Risks

- **A reference can match by accident.** Many engine signals rise and fall together (rpm, air mass, injection time). The script reports every reference that fits, not only the best, and a result stays a hypothesis until a second trip repeats it.
- **The drive matters.** A steady motorway hour identifies little. Accelerating, idling and a cold start in the same trip help. The card does not ask the driver to do anything.
- **Lower quality in the rest of the trip.** A study trip does not record the other ~480 signals. That is why the mode is not remembered.
- **Link rate.** Trips 11 and 12 ended at 2.0 and 0.9 signals/s. Below about 1 signal/s a 40-minute trip may finish only one group.

## Out of scope

- Payloads over 4 bytes, text and the two multi-byte PIDs `03` and `70` (51 codes; they need a byte-by-byte analysis).
- Bringing identified codes into the app catalog. That goes in its own SPEC once a second trip confirms them.
- Why `multiPid` is off on this link (open since SPEC 0082). With it on, a study trip would go faster.

## Affected files

- New: `lib/study_plan.ts`, `lib/study_scheduler.ts`, `services/study_repository.ts` (+ tests), `scripts/identify_codes.py` (+ a self-test on the synthetic trip).
- Changed: `services/trip_logger.ts`, `services/trip_service.ts`, `services/sweep_bus_context.ts`, `lib/trip_format.ts`, `components/TripLogCard.tsx` (+ tests).
- Docs: `docs/TRIP_FORMAT.md`, `.claude/PROJECT_MAP.md`, `docs/index.html` (row 0083), `docs/PROJECT_METADATA.json`.

## Closing notes (2026-12-22)

Headless part done; AC9 waits for a study trip on the car.
- Measured with the real scheduler over 165 engine codes in 40 minutes: 1 finished group at 0.9 signals/s, 2 at 1.3, 5 at 2.0 and 8 at 3.0. The first group ends at 20, 13.5, 7.4 and 4.7 minutes.
- After the last group the trip starts again from the first, so a long trip keeps collecting reads.
- Reads that never reached the bus (ignition off, link lost) do not count as failures of a code.
- A sweep that starts while a study trip runs sends one request before it pauses.
- The simulator gained four uncatalogued engine DIDs (3A01-3A04). A headless study trip over them at 2 requests/s, analysed with the script, gives the three planted meanings.
- The match threshold is R² 0.8, chosen on synthetic groups of 40 reads: 150 of 180 planted copies found, 1 of 360 decoys accepted. Real trips have more references (73 decoded signals in trips 11 and 12, about 10 in a study trip), so expect some chance matches and repeat them in a second trip.
- The script first dismissed a warming-up coolant as a counter. Codes that only rise or fall are now accepted when a usual formula fits as it is.
