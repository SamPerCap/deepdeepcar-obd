# SPEC 0052 — Per-start baseline and drift detection (robust z + CUSUM)

Status: active (partial: AC6 pending manual verification) · Estimated effort: S-M · Depends on: 0044, 0049

## Objective

Detect that something is gradually getting worse (battery losing charge, mixture getting leaner, engine no longer reaching temperature) by comparing each check with the car's own, not with generic thresholds.

## Requirements

- **RF1** Each health check (0049) stores one point per measured, non-grey metric: `restVoltage`, `chargeVoltage`, `fuelTrim`, `warmCoolantMax` (table `health_baselines`, `SCHEMA_VERSION` 3). Max 200 points per metric; the purge is called only from `saveBaselinePoints` (§36).
- **RF2** `application/services/drift_detection.ts:analyzeDrift` (own, ~40 lines; `simple-statistics` for median/MAD):
  - baseline = first min(10, n−1) points (≥ 5; otherwise grey);
  - scale = max(1.4826·MAD, `MIN_SCALE` per metric) so a flat baseline does not fire on noise;
  - robust z of the last one: |z| ≥ 3.5 red, ≥ 2.5 amber;
  - two-sided CUSUM (k = 0.5, h = 5) over the z values after the baseline → sustained drift, amber;
  - message with direction (upward / downward).
- **RF3** «Evolución (deriva)» (Evolution (drift)) section in `HealthScreen`, works without a connection.

## Acceptance criteria

- [x] AC1 CUSUM = recursive definition (fast-check).
- [x] AC2 Grey without points; green inside; amber and red at threshold (oracle from real median/MAD).
- [x] AC3 Slow drift with z < 2.5 detected by CUSUM.
- [x] AC4 Constant series never alarms (fast-check); minimum scale.
- [x] AC5 Repository: points of a check, INSERT + purge, grouped and resilient load; UI analyzes without a connection.
- [ ] AC6 Real usefulness after several weeks of checks — **manual user verification**.

## Doubts

- "Per start": the baseline is fed by guided checks, not by every automatic start (it would require background sampling on connect). If automatic is wanted, the `AlertMonitor` (0050) already samples 05/42/0C and could store a summary per session.

Prompt-score: Clarity 8 · Specificity 9 · Context 8 · Actionability 9 · Scope 9 → **8.6/10 PASS**

## Closing notes (2026-11-28)

No real data to calibrate k/h nor `MIN_SCALE`; standard statistical process control values.
