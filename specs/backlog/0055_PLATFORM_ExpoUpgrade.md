# SPEC 0055 — Migration Expo 49 / RN 0.72 → Expo 52+ (platform)

**Origin:** audit 2026-11-29, P1-21 (block G). **Estimated Effort:** L (2-4 days, in steps; split into 0055a/b/c when starting).
**Status:** backlog. Left out of block G due to cost/risk (see "Why it was not done in block G").

## Context

DeepDeepCar is a personal-use APK installed by hand (never Google Play). Today: Expo 49, RN 0.72,
Gradle 8.0.1 (JDK 17), `react-native-ble-plx` 2.0.3, `expo-notifications` 0.20, `expo-sqlite` 11
(legacy `openDatabase` API), Jest with `jest-expo` 49 and `@testing-library/react-native` 12.

What justifies migrating **without** the Play Store:
- Android 15/16: forced edge-to-edge behavior (API 35 target) does not apply while targetSdk stays at 33/34,
  but Expo 49 no longer receives security patches or crash fixes on new devices.
- ble-plx 3.x fixes disconnections and Android 12+ permission handling; 2.x is not maintained.
- Hermes / RN 0.74+ improve performance and memory (useful for live telemetry).

What does **not** justify it (out of scope, Play only): targetSdk required by the store, upload keystore,
listing and policies.

## Why it was not done in block G

A jump of 3 major SDKs (49→50→51→52) with chained breaking changes: `expo-sqlite` moves to the new API
(`openDatabaseAsync`, rewrites `db/database.ts` and all repositories + their mocks), ble-plx 3.x
(changes the signature of `BleManager`/errors), optional New Architecture in 52, new Gradle 8.x/AGP,
`jest-expo` and RNTL 12→13. High risk of breaking BLE without hardware to verify it in this session.

## Plan by steps (each step = build + green tests + APK installed and tested with the iCar Pro)

1. **49 → 50**: `npx expo install expo@^50 --fix`; RN 0.73; review `jest-expo`; `build-apk.ps1 -Prebuild`.
2. **50 → 51**: RN 0.74; `expo-sqlite` → `expo-sqlite/legacy` as an intermediate step (without rewriting repos).
3. **51 → 52**: RN 0.76; ble-plx 3.x (adapt `react_native_ble_byte_pipe.ts`, `ble_scanner`); New Architecture
   disabled (`newArchEnabled: false`) until ble-plx is checked with it.
4. **new sqlite**: migrate from `expo-sqlite/legacy` to the async API (its own SPEC if it grows).

Keep `plugins/with_android_permissions.js` (P1-23): check the merged manifest after each step
(`android/app/build/intermediates/merged_manifests/release/AndroidManifest.xml`).

## Acceptance criteria

- [ ] `.\scripts\check.ps1` and `npm run lint` green after each step.
- [ ] `.\scripts\build-apk.ps1 -Prebuild` produces the APK at each step.
- [ ] Merged manifest with the same permissions as today (P1-23).
- [ ] **Manual user verification**: connect to the iCar Pro, discovery, live telemetry and alerts on an
      Android 13+ phone with the APK of each step.

## Affected files (estimated, diff when starting)

`packages/mobile/package.json`, `package-lock.json`, `app.json`, `jest.config.js`, `babel.config.js`,
`src/db/**`, `src/infrastructure/ble/react_native_ble_byte_pipe.ts`, `src/services/ble_scanner.ts`,
`scripts/_common.ps1` (if JDK/Gradle changes).
