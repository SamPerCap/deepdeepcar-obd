# SPEC 0049 — Guided health check (battery, alternator, thermostat, fuel trims)

Status: active (partial: AC7 pending manual verification) · Estimated effort: M · Depends on: 0045, 0054

## Objective

A ~60 s check that anyone can do in a car park: ignition on without starting, start, idle. Traffic light per subsystem with the measured value and the reason why.

## Requirements

- **RF1** Sample (`HealthSample`): PID 0C rpm, 42 module voltage, 05 coolant, 06/07 STFT/LTFT bank 1, 1F time since start. A PID that gives `NO DATA` is not requested again in that check.
- **RF2** `application/services/health_check_service.ts:evaluateHealth` (pure, `simple-statistics`), thresholds in `HEALTH_THRESHOLDS`:
  - resting battery (rpm = 0): median ≥ 12.4 V green, ≥ 12.0 amber, otherwise red;
  - charging (rpm ≥ 500): median 13.5-14.8 V green, 13.0-15.0 amber, otherwise red;
  - thermostat: max ≥ 110 °C red (overheating); ≥ 80 green; if < 80 and runtime < 600 s grey (repeat when hot); ≥ 75 amber; otherwise red;
  - fuel trims (coolant ≥ 70 °C and rpm ≥ 500): |mean(STFT+LTFT)| ≤ 10 % green, ≤ 20 % amber, otherwise red, with direction (lean/rich);
  - < 3 valid samples → grey. One `logDecision` per rule.
- **RF3** `collectHealthSamples(count, interval, deps)`: **one mutex acquisition per sample** (live telemetry interleaves, §44); cancelable.
- **RF4** Section in `HealthScreen` with instructions, progress, result and disclaimer; on unmount the loop is cancelled and pending `setTimeout`s are cleared (§12).

## Acceptance criteria

- [x] AC1 Battery and charging limits (oracles from the constants ± ε).
- [x] AC2 Median robust to an isolated spike; < minSamples → grey.
- [x] AC3 Thermostat: green, grey for short time, amber/red after 600 s, overheating.
- [x] AC4 Fuel trims: property (fast-check) traffic light = f(|mean|); cold engine does not count.
- [x] AC5 Sampling: J1979 formulas, one mutex call per sample, NO DATA requested once, cancellation.
- [x] AC6 UI: 60 samples with fake timers → result; unmounting midway does not keep sampling.
- [ ] AC7 Real check on the Ibiza cold and hot — **manual user verification**.

## Doubts

- The EA211 may not report PID 42 (module voltage); then battery/charging come out grey. Alternative: `ATRV` (voltage at the adapter's pin 16), not implemented so as not to mix AT into the read queue — decide after seeing discovery.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-11-28)

`simple-statistics` (median/mean) works in Jest without transforming. Generic 12 V gasoline thresholds; not calibrated with the car.
