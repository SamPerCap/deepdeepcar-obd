# SPEC 0082 — Trip scheduler: no start-up starvation, critical signals first

Status: active 2026-12-20 · Estimated effort: S-M (about one day) · Depends on: 0069 (trip logging), 0070 (packing), 0071 (background sweep guard), 0081 (trip consumption)
Validation: /prompt-score 8/10 (2026-12-20).

## Objective

The trips of 2026-12-20 (`ddc-trip-11.json`, 40.3 min; `ddc-trip-12.json`, 20.9 min; APK `0470cef`) show two faults that halve the distance and litres on the trip card.

1. **Start-up starvation.** In trip 11, PID 0D (speed) was read at 1 s and 71 s, then not again until 384 s. Trip 12 has the same hole. During those minutes the loop read only slow signals it had never read: 333 engine-slow samples from 119 s to 374 s, against 1 fast sample.
   - Root cause, in `lib/trip_scheduler.ts:TripScheduler.next`: every entry starts with `due: 0`, and the logger passes the epoch clock (`Date.now`). A never-read entry therefore scores `(now − 0) / period`, about 1.8e12 / period, and beats any signal that has been read once.
   - The unit chaining (`nearlyDue`) is also always true for `due: 0`.
   - A simulation with the 509 real signals of trip 11 at 1.4 signals/s reproduces the hole exactly (speed reads at 1 s, 71 s, 384 s). The same simulation with a clock starting at 0 reads speed every ~26 s.
2. **Too few critical reads.** The link gives 1–2 requests/s (`multiPid: false` in both trips; `multiDid` true only in trip 12). With 15 fast signals the fast period is 10–20 s, and PID 0D / DID 113F often exceed the 20 s gap that `lib/trip_consumption.ts` refuses to bridge.
   - Trip 11: the card integrates 19.9 km and 0.95 L, against 38.2 km and 1.94 L without the gap rule. PID 31 confirms 38 km.
   - Trip 12: the card integrates 10.4 km and 0.61 L, against 20.9 km and 0.93 L.

## Design decisions

**Decided 2026-12-20 (user, plan mode):** critical is a scheduler-internal priority, not a fourth tier. `signals[].tier` stays `fast` and the trip file only gains `scheduler.critical {refs, periodMs}`, so RF4's tier change does not apply.


- **Never-read entries count from the trip start, not from 1970.** The scheduler takes the trip start time. Their first due time is spread over one period of their tier (deterministic, by input order), so 450 slow signals do not all fall due in the first second.
- **A `critical` set ahead of `fast`.** It holds speed (`PID:0D`) plus the trip's fuel-rate ref (`pickFuelRateRef`). It has its own 2 s target and a reserved share of the budget (proposed 50 %), taken before fast/medium/slow are planned.
  - At 1.3 signals/s that gives about one read each every 3 s, well under the 20 s gap.
  - Whether `critical` becomes a fourth `TripTier` (visible in `ddc-trip` `signals[].tier` and `scheduler.targetsMs`) or a scheduler-internal priority on top of `fast` is the open choice. A fourth tier is additive in the trip format (still version 1) but touches `lib/trip_format.ts` and `docs/TRIP_FORMAT.md`.
- **The 20 s gap rule stays.** With RF2 the gaps fall under it. The card states how much of the trip was integrated instead of guessing the rest.

## Requirements

- **RF1 — Start time in the scheduler** (`lib/trip_scheduler.ts:TripScheduler`, `services/trip_logger.ts:start`): the constructor takes the trip start. Entries are first due at `start + stagger(order, tier period)`. `score` and `nearlyDue` never see `due: 0`. `maxLag` keeps ignoring never-read entries.
- **RF2 — Critical signals** (`lib/trip_scheduler.ts:planTierPeriods`, `TripScheduler.next`): the critical refs get their own period from a reserved budget share. In `next`, a due critical ref always enters the batch of its header, and the unit chaining does not run while a critical ref is overdue. `FAST_MIN_SHARE` applies to the budget left after critical.
- **RF3 — Integration coverage** (`lib/trip_consumption.ts:TripConsumption.snapshot`, `components/TripLogCard.tsx`): the snapshot adds `coveredMs`, the time inside bridged speed gaps. The card appends «· 52 % del viaje» when coverage is below 90 % of the elapsed trip time.
- **RF4 — Trip format** (only if critical is a tier): `signals[].tier` may be `critical`, and `scheduler.targetsMs` / `periodsMs` gain the key. Document it in `docs/TRIP_FORMAT.md` (additive).

## Acceptance criteria

1. [x] **AC1** Scheduler simulation test with a synthetic signal set of the same shape as trip 11: 2 critical, 13 fast, 39 medium and 455 slow signals, of which 60 are on unit headers. The clock starts at an epoch value (1.797e12) and runs at 1.3 and 2.0 signals/s. Over the first 10 minutes, the longest gap between two reads of `PID:0D` and of `DID:113F` is at most 10 s. Every slow signal is read at least once within two slow periods.
2. [x] **AC2** The same simulation with the clock at 0 gives the same read pattern (no dependence on the clock origin).
3. [x] **AC3** `trip_logger` test with an epoch-valued fake clock: speed and fuel rate are read in the first 10 s, and again within 10 s from then on, while 400 never-read slow signals are pending.
4. [x] **AC4** `trip_consumption`: `coveredMs` against a programmatic oracle (§14). The card shows the coverage suffix below 90 % and hides it at 90 % or more.
5. [x] **AC5** Existing scheduler, sweep-guard (`did_sweep_pacing`) and trip-format tests still pass. Any test that hardcodes tier lists or `targetsMs` keys is updated (§45).
6. [x] **AC6** Type-check, lint and the full mobile run green. Counts and coverage are taken from the real run.
7. [ ] **AC7 — manual user verification:** on a real drive of 20 minutes or more, the exported `ddc-trip` shows the speed median gap at 7 s or less (6.2 s simulated at the 1.3 signals/s of 2026-12-20) with no gap over 20 s after the first minute. The card distance is within 5 % of the odometer (DID 10E0 or PID 31 delta).

## Out of scope

- Why `multiPid` was off in both trips (the probe in `infrastructure/link_tuning.ts`). Recording it on the connection log is enough here (sin verificar whether it was on in earlier trips). A separate SPEC follows if it turns out to be a probe fault.
- Bridging gaps with rpm or odometer data, and auto-starting a trip on connect. About 18 km were driven between trip 11's end and trip 12's start (odometer 90,080 at trip 11's start, 90,137 at trip 12's start).

## Affected files

- Changed:
  - `lib/trip_scheduler.ts` (+ test)
  - `services/trip_logger.ts` (+ test: passes the start time and critical refs)
  - `lib/trip_consumption.ts` (+ test)
  - `components/TripLogCard.tsx` (+ test)
  - `lib/trip_format.ts` (+ test, only with RF4)
- Docs:
  - `docs/TRIP_FORMAT.md`
  - `.claude/PROJECT_MAP.md`
  - `docs/index.html` (row 0082)
  - `docs/PROJECT_METADATA.json`

## Closing notes (2026-12-20)

Headless part done; AC7 waits for a drive with the new APK.
- Unpacked batches are capped at 4 while the trip has critical signals (`MAX_BATCH_BESIDE_CRITICAL`): with 8 DIDs at ~0.77 s the other critical signal waited 12.3 s in the AC1 simulation.
- Periods are rounded to whole ms, so due times stay exact on an epoch clock (AC2).
- On the real 509 signals of `ddc-trip-11.json` at 1.3 signals/s, speed is read 111 times in 10 minutes with a 6.2 s maximum gap. Before the change it was read 13 times, with a 313 s hole.
- The price: other fast signals every ~37 s, and slow ones about once an hour at that rate.
- Mobile run: 222 suites, 2,933 tests, 91.6 % statements, 86.83 % branches.
