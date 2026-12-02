# SPEC 0048 — Used-car check

Status: active (partial: AC6 pending manual verification) · Estimated effort: S-M · Depends on: 0047

## Objective

Before buying a used car, detect what the ECU gives away: recently cleared faults (to hide them), uncompleted self-diagnostics, use with the indicator light on, and present faults. Show the VIN so it can be compared with the paperwork.

## Requirements

- **RF1** J1979 counters since the last clearing: PID 30 (warm-ups, A), 31 (km, A·256+B), 21 (km with MIL), 4D (min with MIL), 4E (min since clearing). `NO DATA` → `null` (unsupported, grey).
- **RF2** `application/services/used_car_service.ts:evaluateUsedCar` (pure), thresholds in `USED_CAR_THRESHOLDS`:
  - recent clearing: km < 100 or warm-ups < 5 → red; km < 500 or warm-ups < 20 → amber; otherwise green; no data → grey;
  - incomplete monitors ≥ 2 → amber;
  - MIL on → red; km or min with MIL > 0 → amber; no data → grey;
  - confirmed DTCs (max of mode 03 and PID 01 count) → red; pending → amber.
  - One `logDecision` per rule.
- **RF3** `readVin` (09 02, multi-frame from 0045): shown on screen only. `LoggingBleBytePipe` does not log the rx of 0902/22F190/22F18C (the VIN in hex escaped the text anonymizer).
- **RF4** Section in `HealthScreen` with verdict, checks, VIN and `USED_CAR_DISCLAIMER`.

## Acceptance criteria

- [x] AC1 Recent-clearing limits (8 cases, oracles from the constants).
- [x] AC2 Recent clearing + incomplete monitors → red with message.
- [x] AC3 Monitor and MIL rules; clean car green with 5 decisions.
- [x] AC4 `runUsedCarCheck` decodes counters and VIN; no mode 04.
- [x] AC5 The per-request log omits the VIN's rx; the UI shows VIN and verdict.
- [ ] AC6 Check on the Ibiza and on another car — **manual user verification**.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 9 → **8.8/10 PASS**

## Closing notes (2026-11-28)

The thresholds are own judgment; no fleet data to calibrate them. If a VIN rx does not parse, the connector's warn does include `rawHex` (low risk, noted).
