# SPEC 0081 — Trip consumption from the fuel-rate signal

Status: active 2026-12-17 · Estimated effort: S (half a day) · Depends on: 0069 (trip logging), 0070 (DID packing), 0080 (export fixes, done first by user decision 2026-12-17)
Validation: split from 0080 (/prompt-score 8/10, 2026-12-17).

## Objective

**Fuel rate is sampled every ~13.6 s.** DID 113F (fuel rate, L/h, found by the sweep on 2026-12-10) is a medium-tier signal. Its integral matched a speed-density estimate within 7 % on 30 km (1.49 L vs 1.60 L), but 37 of its 123 samples fell in overrun fuel cut, so coarse sampling makes short trips noisy. The trip card shows no consumption at all.

Trace `ddc-trace-42.jsonl` (the whole 2026-12-16 drive, 44.5 min) confirms the signal: 45.5 km by speed integral against 45 km on the engine odometer (DID 10E0 89,865 → 89,910), and 2.32 L from DID 113F, 5.1 L/100 km, with the tank reading 22 → 19 L in 1 L steps.

## Design decisions

- **Fuel rate is a fast-tier signal; consumption is computed from it.** The trip status integrates L/h over time (trapezoid, gaps over 20 s not bridged) and distance from PID 0D the same way. The card shows litres and L/100 km only when the car offers a fuel-rate signal (DID 113F, or PID 5E as the standard fallback); nothing is estimated from MAP.

## Requirements

- **RF1 — Fuel rate in the fast tier** (`lib/trip_scheduler.ts:FAST_REFS`): add `DID:113F` and `PID:5E`. The DID packing of 0070 keeps it in the multi-DID requests.
- **RF2 — Trip consumption** (`services/trip_logger.ts` status, `components/TripLogCard.tsx`): `TripStatus` gains `distanceKm` and `fuelLitres` (null without a fuel-rate signal). The card shows «12,4 km · 0,61 L · 4,9 L/100 km»; L/100 km only above 1 km. Pure integrator in `lib/trip_consumption.ts`.

## Acceptance criteria

1. [x] **AC1** `tierFor('DID:113F')` and `tierFor('PID:5E')` are `fast`.
2. [x] **AC2** `trip_consumption`: trapezoid integral of a synthetic L/h series and speed series against a programmatic oracle (§14); gaps over 20 s are not bridged; no fuel-rate signal → `fuelLitres` null and the card shows distance only.
3. [x] **AC3** Type-check, lint and the full mobile run green: 222 suites, 2,920 tests, 91.56 % statements, 86.74 % branches.
4. [ ] **AC4 — manual user verification:** the trip card shows km, litres and L/100 km on a real drive, close to the trace analysis.

## Affected files

- Changed: `lib/trip_scheduler.ts` (+ test), `services/trip_logger.ts` (+ test: `TripStatus.distanceKm`/`fuelLitres`, fed from the read tap), `components/TripLogCard.tsx` (+ test, `trip-log-consumption` line).
- New: `lib/trip_consumption.ts` (+ test).
- Docs: `.claude/PROJECT_MAP.md`, `docs/index.html`.

## Closing notes (2026-12-17)

Headless part done; AC4 waits for a drive with the new APK. The integrator decodes the raw bytes with the signal's catalog `BYTES_LINEAR` formula (`linearValue`), so it needs no second decode path. Run over the series of `ddc-trace-42.jsonl` it gives 45.5 km, 2.21 L, 4.9 L/100 km: 0.11 L under the manual analysis (2.32 L), because in that drive DID 113F was read every ~13.6 s and the gaps over 20 s are not integrated; at the fast tier (~2 s) that loss goes away. The card line appears once the status carries a distance (from the first status of a trip on this version).
