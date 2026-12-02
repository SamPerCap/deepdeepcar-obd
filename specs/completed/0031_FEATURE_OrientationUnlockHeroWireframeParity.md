# SPEC: Fix locked rotation and vehicle silhouette misaligned with respect to the web design

## Objective
Fix two fidelity regressions of the Android migration detected by the user after testing the APK: (1) the app stays locked in portrait and cannot rotate to landscape when the device is turned, and (2) the wireframe silhouette of the vehicle in the Home hero does not reproduce the framing/opacity/mirroring that the web already has tuned and confirmed by the user — it is ported as a separate image box instead of as a decorative background behind the text.

## Problem/Context
Both points are verified in the real code, not assumed:

**1. Locked orientation** — `packages/mobile/app.json:6` has `"orientation": "portrait"`. After `expo prebuild`, this translates to `packages/mobile/android/app/src/main/AndroidManifest.xml:24`, where `<activity android:name=".MainActivity" ... android:screenOrientation="portrait">` hard-locks the activity to portrait at system level — not even with the device's rotation lock turned off does Android allow this app to rotate. This was an explicit decision documented as an NFR in SPEC 0025 ("Portrait-only (already the fixed orientation declared in `app.json`) — a viewport matrix like on the web is not required"), but the user now asks to revert it: portrait by default, but able to rotate to landscape.

Also verified: no component in `packages/mobile/src` uses `Dimensions.get()` with fixed width/height values (grep with no results) — the existing layouts (`HomeScreen`, `DevicesScreen`, `TelemetryAdvancedScreen`, `SettingsScreen`, `LogsScreen`, `DiagnosticProbeScreen`, `DashboardScreen`) rely on `flex`/`ScrollView`/percentages, not on hardcoded screen dimensions — this reduces the risk of visual breakage when unlocking rotation, but does not rule it out (none has ever been seen in landscape).

**2. Misaligned vehicle silhouette** — exact comparison between implementations:

- **Web** (`packages/backend/public/css/app.css:163-178`, final value after 3 adjustment commits following SPEC 0023 — `87f2942` "bigger, no empty margin", `5f8a358` "mirror to face right", `2957f67` "fine-tune position, confirmed good by user"):
  ```css
  .hero-silhouette {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover; object-position: 56% 50%;
    transform: scale(-1.6, 1.6); transform-origin: 51.5% 50%;
    opacity: 0.65; pointer-events: none;
  }
  ```
  It is a full-bleed decorative background (`inset:0` over `.hero-widget`), cropped and centered on the real bounding box of the car in the PNG (avoids the wide transparent margin of the asset), flipped horizontally so the car faces right, semi-transparent (0.65) so as not to compete with the text painted on top.

- **Mobile** (`packages/mobile/src/components/VehicleInfoCard.tsx:62-69`):
  ```tsx
  <View testID="vehicle-wireframe-container" style={styles.wireframeContainer}>
    <Image testID="vehicle-wireframe-image" source={WIREFRAME_IMAGE}
      style={styles.wireframeImage} resizeMode="contain" />
  </View>
  ```
  with `wireframeContainer: { width:'100%', height:140, borderRadius, overflow:'hidden', backgroundColor: colors.surface2 }`. It is a separate 140px box with opacity 1.0, `resizeMode="contain"` (does not crop, leaves visible the wide transparent margin of the PNG that the web precisely avoids), no mirror, and placed **before** the text (badge → wireframe → name → meta), not as a background behind it.

  The asset is the same file (`seat-ibiza-6f-wireframe.png`, copied from the same PNG used by the web — SPEC 0025 FR4 cites it explicitly), so the problem is 100% style/composition, not asset.

## Functional Requirements
- [x] FR1: `packages/mobile/app.json` — change `"orientation": "portrait"` to `"orientation": "default"` (valid Expo value that forces no lock; Android follows the system's sensor/rotation setting, starting in the real physical orientation of the device, which in normal handheld use of a phone/tablet is portrait).
- [x] FR2: Regenerate the native project (`expo prebuild --platform android --clean`, same procedure as SPEC 0030/roadmap) and confirm in `android/app/src/main/AndroidManifest.xml` that the `.MainActivity` activity NO longer has the attribute `android:screenOrientation="portrait"` (absent = the system decides) and that `android:configChanges` keeps `orientation|screenSize` (already present, prevents the activity from being destroyed/recreated on every turn — without this, rotation would work but with flicker/state loss).
  - **Verified 2026-07-22**: Expo writes `android:screenOrientation="unspecified"` in the regenerated AndroidManifest (functional equivalent of absent — the attribute is always emitted; no trace of `portrait`). `android:configChanges` keeps `orientation|screenSize`.
- [x] FR3: Redesign `VehicleInfoCard.tsx` (hero, `card` container) to reproduce the web composition: the silhouette `Image` becomes a background layer absolutely positioned occupying the whole card (`position:'absolute'`, `top:0,left:0,right:0,bottom:0` — RN equivalent of `inset:0`; the `card` container needs `position:'relative'` and `overflow:'hidden'` to crop/anchor), with `resizeMode="cover"` (equivalent to `object-fit:cover`), `opacity: 0.65`, `transform:[{scaleX:-1.6},{scaleY:1.6}]` (mirror + scale, equivalent to `scale(-1.6, 1.6)` — RN's default transform origin is the center of the element, a reasonable approximation to the web `transform-origin: 51.5% 50%` without needing a custom origin computation), and `pointerEvents="none"`. The link badge, the vehicle name and the meta chips are rendered AFTER the `Image` in the JSX (child order = paint order in RN, like natural z-index in the DOM) so they sit visually on top.
  - **Fidelity note**: RN `Image` does not support a property equivalent to `object-position` (off-center crop, here 56%/50% horizontal) in RN 0.72/Expo 49 without new dependencies. `resizeMode="cover"` alone centers the crop at 50%/50% — a reasonable approximation of the web design but not identical. If after the visual verification (AC3) the rightward bias of the web crop is missed, evaluate in a later cycle whether it is worth shifting the `Image` with an additional `translateX` (position absolute with negative `left`) instead of blocking this SPEC over that detail.
- [x] FR4: Keep the existing `testID`s (`vehicle-wireframe-container`, `vehicle-wireframe-image`, `vehicle-link-badge`, `vehicle-link-badge-dot`, `vehicle-link-badge-label`, `vehicle-name`, `vehicle-platform`) — it is a structure/style change, not a testing-contract change; update only the assertions of `VehicleInfoCard.test.tsx` that depend on values that disappear (fixed height 140, `resizeMode="contain"`).
- [x] FR5: Update the NFR of SPEC 0025 ("Portrait-only... a viewport matrix is not required") — that already completed SPEC is not rewritten, but this SPEC leaves explicit record in its own text that it replaces it, and in `docs/index.html` (SPEC 0025 section or a note for this SPEC) the change of stance is reflected.

## Non-Functional Requirements
- The app is not redesigned for landscape (it is not a new "optimized landscape view") — the scope is to unlock rotation and verify that existing screens do not visually break when turning (basic reflow via flex/ScrollView), not to create landscape-specific layouts.
- Zero new dependencies — neither `expo-screen-orientation` nor any image library; everything is resolved with the already supported Expo config (`orientation: "default"`) and with native RN `style`/`transform`.
- `packages/backend/public` is not touched (the web remains the design reference, it is not modified).
- The asset `seat-ibiza-6f-wireframe.png` is not recompressed or replaced — same file, only its rendering style changes.

## Acceptance Criteria
- [x] AC1: `android:screenOrientation` is absent from the `<activity>` tag of `.MainActivity` in the regenerated `AndroidManifest.xml` — verifiable with grep after `expo prebuild --clean`.
  - **Verified 2026-07-22**: Expo writes `android:screenOrientation="unspecified"` (functional equivalent of absent — the attribute is always emitted; no trace of `portrait`).
- [ ] AC2 (manual, user verification): when opening the app and turning the physical device, the screen rotates to landscape without staying frozen in portrait, and when turning back it returns to portrait without crashing. Verify at least in `HomeScreen` (the most complex: header+hero+grid+quick actions+alerts+menu) that there is no grossly cut off/overflowing content in landscape (acceptable reflow, not a pixel-perfect redesign).
  - **Pending manual verification by the user on device.**
- [ ] AC3 (manual, user verification): in Home, the vehicle silhouette appears as a semi-transparent background behind the badge/name/meta chips (not as a separate box above the text), flipped to face right, without the wide transparent margin of the original PNG visible as a gap — compare visually against the web (`packages/backend/public` running or a reference capture).
  - **Pending manual verification by the user on device.** Note: If after AC3 the `object-position` crop is missed, the compensation fallback (adding `translateX` to the `Image`) is documented for a later cycle (§3 FR3 fidelity note).
- [x] AC4: All existing mobile tests kept passing after the `VehicleInfoCard` structure change (353/353 + the new ones from this SPEC) — no test of other screens depends on the internal structure of `VehicleInfoCard` beyond its `testID`s (verify with a grep of `vehicle-wireframe` and `vehicle-link-badge` outside `VehicleInfoCard.test.tsx`).
- [x] AC5: `expo prebuild --clean` + `gradlew assembleRelease` still produce an installable APK after these changes (same non-regression criterion as SPEC 0030 AC4).

## Architectural Constraints
- Purely presentation change: zero domain logic, zero new calls to services/hooks.
- `VehicleInfoCard` remains a pure presentation component (props in, JSX out), same pattern as the rest of `packages/mobile/src/components`.
- Confirmed stack: Expo `^49.0.0`, React Native `^0.72.0` — any technique proposed by the Architect for the image crop/position must be compatible with that version without new dependencies (see fidelity note in FR3).

## Affected Files (planned)
- `packages/mobile/app.json` (MODIFIED — FR1)
- `packages/mobile/android/` (REGENERATED via `expo prebuild --clean` — FR2)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFIED — FR3, FR4)
- `packages/mobile/src/components/VehicleInfoCard.test.tsx` (MODIFIED — FR4, new tests for opacity/resizeMode/transform/render order)
- `docs/index.html` (MODIFIED — FR5, update note about SPEC 0025)

## Dependencies / order
- Does not depend on any active SPEC; it is an adjustment over already completed work (SPEC 0025 hero, roadmap Phase 5/SPEC 0030 packaging).
- Explicitly reverts an NFR of SPEC 0025 (portrait-only) — blocks nothing else in the roadmap, all phases (1-5) are already closed.
- Orthogonal to any BLE/UDS logic — does not touch `services/`, connection `hooks/`.

## Estimated Effort
- [X] S (hours) — two concrete, bounded adjustments (orientation config + restyle of an already existing component), with no new logic or new screens.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (two concrete problems, each with root cause verified in exact code) · Specificity 9 (exact CSS values cited from the final web commit, exact lines of `app.json`/`AndroidManifest.xml`/`VehicleInfoCard.tsx`, exact testIDs to preserve) · Context 9 (compares real web vs mobile implementation, does not assume; cites the commit history that tuned the web design and the NFR of SPEC 0025 that this SPEC explicitly reverts) · Actionability 8 (100% orchestratable with no pending user decisions; the only soft point — FR3 fidelity note about `object-position` — already comes with an explicit way out that does not block) · Scope 8 (well-bounded S: config + one component, explicitly does NOT include a landscape redesign). **Score ≈ 8.6/10 → PASSES.**

---

## Closure (2026-07-22)

SPEC 0031 completed — the Android app now rotates freely with the device (Expo "default" orientation) instead of being locked in portrait, and the vehicle wireframe hero reproduces the web composition as a semi-transparent background with mirror+scale (cover, 0.65 opacity, transform scaleX -1.6 / scaleY 1.6) instead of a separate 140px box.

**Verified figures**:
- Mobile suite: **362 tests / 47 suites**, all green (353 previous + 9 new in `VehicleInfoCard.test.tsx` = 15 `it` blocks, 19 total executions).
- Mobile coverage: **90.6% statements** (All files, after `jest --coverage`).
- Typecheck: clean (`tsc --noEmit`).
- Release APK: **BUILD SUCCESSFUL** (29 MB, `gradlew assembleRelease` in 5m25s).

**FR1-FR5 automated**; AC1 verified in the regenerated AndroidManifest (`android:screenOrientation="unspecified"`, no trace of `portrait`); AC4 and AC5 verified (green suite, functional APK); AC2 and AC3 remain as **manual verification by the user on device** (real rotation, visual appearance) — they do not block closure.

**Fallback note**: If AC3 reveals that the `object-position: 56% 50%` crop of the web is missed in the centered RN approximation (50%/50%), the cheap fallback is to add a compensating `translateX` to the `Image` in a later cycle — this SPEC closes with the accepted approximation.

---

## Retrospective

**Real vs. estimated**: S estimated (hours) → actual cycle ≈45-50 min wall-clock, including the APK build and diagnosis of an intermediate build failure. Consistent with the calibration of `docs/LESSONS.md §2` (minutes of active agent time, not person-hours).

**Model exception explicitly requested by the user**: "NEVER Fable" (GLOBAL v1.1) was lifted only for this cycle — Architect and Dev with `claude-fable-5` (Tests/Review Sonnet, Docs Haiku, unchanged). Result: exact contract, green on the first try, zero deviations, no session limit exhausted. A low-consumption datapoint, it does not change the model table of CLAUDE.md §8. Detail: `docs/LESSONS.md §40`.

**What went well**:
- Exact contract between Tests/Dev in parallel, zero integration iteration (reinforces §3/§35/§36).
- Dev detected and reported (did not silence) a test snippet from the contract that did not pass strict `tsc --noEmit` (TS7006) — resolved with a minimal structural type, with no new dependencies. Extends §14 to strict-TypeScript validity. See `docs/LESSONS.md §37`.
- Review APPROVED with no blockers; release APK generated successfully after resolving the build incident.

**What went wrong / process findings**:
- `expo prebuild --clean` deleted `android/local.properties`, causing a Gradle error with a misleading symptom and exit code masked by a pipe to `tail`. Candidate for a living rule in CLAUDE.md (post-prebuild procedure). See `docs/LESSONS.md §38`.
- `PROJECT_METADATA.json` debt from several eras (SPECs 0017-0023 never re-measured), uncovered by the orchestrator's programmatic rollup check — extends §36. See `docs/LESSONS.md §39`.
- Grouped minor notes (shifted cwd in background commands; AC1 worded against the ideal instead of the real Expo output). See `docs/LESSONS.md §41`.

**Workflow changes**: `docs/LESSONS.md §37-41` (new); `CLAUDE.md §4.1` (new bullet: post-`expo prebuild --clean` procedure for `android/local.properties`). Full detail in `docs/RETROSPECTIVE.md` (Feature 0031).
