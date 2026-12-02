# SPEC 0050 — Live alerts (overtemperature, voltage, cold engine)

Status: active (partial: AC6-AC7 pending manual verification) · Estimated effort: S-M · Depends on: 0049 · Library: `expo-notifications` ~0.20 (SDK 49)

## Objective

Warn with a local notification, on any screen and with the app in the foreground, of situations that call for immediate action: overheated engine, alternator that does not charge or overcharges, cold engine revved.

## Requirements

- **RF1** `application/services/alert_engine.ts:AlertEngine` (pure). Rules in `ALERT_RULES`, thresholds in `ALERT_THRESHOLDS`:
  - `overheat` (critical): coolant ≥ 110 °C sustained 5 s; re-arms < 105 °C;
  - `lowVoltage`: < 12.0 V with rpm ≥ 500 sustained 10 s; re-arms ≥ 12.8 V;
  - `highVoltage`: > 15.2 V sustained 10 s; re-arms ≤ 14.8 V;
  - `coldHighRpm` (info): coolant < 50 °C and rpm > 3500 sustained 2 s.
  - After firing, it does not repeat until re-armed (hysteresis) **and** 5 min have passed (cooldown).
- **RF2** `services/alert_notifier.ts`: permission (Android 13+), high-importance `live-alerts` channel, immediate notification; logs each alert (value and threshold). Never throws.
- **RF3** `hooks/useAlertMonitor.ts:AlertMonitor` mounted in `App.tsx`: only with a connection; every 5 s reads 05/42/0C (reuses `readHealthSample` excluding 06/07/1F) with **one mutex acquisition per tick**; ticks chained with `setTimeout` (never overlapping); cleaned up on disconnect/unmount.

## Acceptance criteria

- [x] AC1 Debounce: fires on meeting `holdMs`, not on spikes.
- [x] AC2 Hysteresis + cooldown (full sequence).
- [x] AC3 Low voltage only while running; cold engine revved.
- [x] AC4 Properties: with no data or in the safe zone it never fires (fast-check).
- [x] AC5 Monitor: notifies once, does not sample while disconnected, does not overlap ticks, unmounting stops it.
- [ ] AC6 Real notification on the phone (Android 13 permission, channel) — **manual user verification**.
- [ ] AC7 Cost on live telemetry (3 requests / 5 s) acceptable in the car — **manual user verification**.

## Out of scope

Alerts with the app in the background (requires a foreground service/background task; BLE in the background on Android is another SPEC). User adjustment of thresholds.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-11-28)

No `expo-notifications` plugin in `app.json`: for local notifications on Android the library alone is enough (unverified on a real APK; if the permission does not appear, add `"plugins": ["expo-notifications"]` and re-`prebuild`). The monitor is always active with a connection; a setting to turn it off remains as an improvement.
