# SPEC 0047 — Readiness monitors and pre-ITV check

Status: active (partial: AC6 pending manual verification) · Estimated effort: S-M · Depends on: 0046

## Objective

Say, before going to the ITV (Spanish roadworthiness test), whether what the station can read via OBD (MIL indicator, faults, self-diagnostics) is in order, with an explainable traffic light and a disclaimer.

## Requirements

- **RF1** `core/value_objects/readiness.ts:decodeReadiness(data, sinceClear)` per J1979 (PID 01/41): MIL, DTC count, compression ignition, continuous monitors (B) and non-continuous monitors (C supported, D incomplete) with a gasoline or diesel table. Only the supported ones are returned. `encodeReadiness` as the inverse for tests.
- **RF2** `application/services/pre_itv_service.ts:evaluatePreItv` (pure rule):
  - MIL on → red; confirmed DTCs > 0 → red; pending DTCs > 0 → amber;
  - incomplete monitors > `MAX_INCOMPLETE_MONITORS` (= 0) → amber, with the list and the advice to drive for 2-3 days;
  - no monitors reported → grey (does not penalize);
  - verdict = worst traffic light. Each rule emits `logDecision` (measured, threshold, result).
- **RF3** `runPreItv(requester)`: PID 01 + `readDtcReport`, inside `withTransport`.
- **RF4** «Pre-ITV» section in `HealthScreen` with verdict, checks and `PRE_ITV_DISCLAIMER`.

## Acceptance criteria

- [x] AC1 Encode→decode round-trip for any combination of gasoline/diesel monitors (fast-check).
- [x] AC2 PID 41 does not expose MIL/DTC count; short data throws.
- [x] AC3 Decision table (6 cases) and 4 `logDecision` per evaluation.
- [x] AC4 `runPreItv` reads 0101 + DTC and never sends mode 04.
- [x] AC5 UI shows verdict and disclaimer.
- [ ] AC6 Check on the real Ibiza after a trip — **manual user verification**.

## Open doubts

- The Spanish ITV's criterion on incomplete monitors is unconfirmed (roadmap, doubt 5): hence `MAX_INCOMPLETE_MONITORS = 0` and the result is amber, not red.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 9 → **8.8/10 PASS**

## Closing notes (2026-11-28)

Implemented without new dependencies. The monitor threshold is configurable in a constant so it can be adjusted once the procedure is confirmed.
