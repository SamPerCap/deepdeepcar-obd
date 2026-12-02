# UI Audit — 2026-12-01 (phase 1 of the facelift)

Sources of criteria, read without installing anything: `emilkowalski/skills` (`emil-design-eng`, `animate-expo`) and `impeccable` (`audit.native.md`, `android.md`). Only the rules valid for native Android are applied.

**Method:** grep and static reading of `packages/mobile/src` (screens, components, tokens). **No visual verification**: there are no emulator or device screenshots. Everything about the real appearance is marked (unverified).

Priorities: P0 blocks · P1 important · P2 improvement · P3 polish.

## Strengths (do not touch)

- Contrast guaranteed by a test (`theme/tokens.test.ts`), type scale and spacing with verified steps (UI step 7).
- State = word + icon + color (U6). There are no color dots without text.
- Tab switching without animation (`RootNavigator.tsx:TAB_OPTIONS animation: 'none'`), as Emil recommends for actions performed more than 100 times a day.
- A single icon family (Ionicons), insets with `react-native-safe-area-context`, virtualized lists in the live view ("En vivo", P1-16).
- Modal with `fade` (`ThemedDialog`) and vibration on alerts.

## Findings

| # | P | Finding | Evidence | Proposal |
|---|---|---------|----------|----------|
| 1 | P1 | **No button gives feedback on press.** 49 `<Pressable>`, 0 `pressed` styles, 0 `android_ripple`. Nothing visible happens on touch until the action arrives. | `grep "pressed\|android_ripple" src` = 0 | A `ui/PressableScale` primitive (or `Button`): opacity/scale 0.97 over 100-150 ms on press-in and Android ripple on list rows. Replace the 49 usages progressively. |
| 2 | P1 | **41 literal `fontSize` values outside `typography`** in 11 files. Some are below the scale (10, 11, 12, 13), which contradicts P1-13 (body >= 16). | `VehicleInfoCard.tsx:161` (10), `HealthCard.tsx:98` (11), `TelemetryWidgetCard.tsx:113` (12), `ThemedDialog.tsx:112` (13)… | Map each one to a `typography` role. Add a test that forbids `fontSize: <number>` outside `tokens.ts`, as is already done with colors. |
| 3 | P1 | **Incomplete accessibility labels.** `DevicesScreen` has 5 pressables and 1 role/label; `DiagnosticProbeScreen` has 1 and 0. | per-file count | `accessibilityRole="button"` and a label on all of them. Included in the primitive from #1. |
| 4 | P2 | **Touch targets not guaranteed.** `touch.minTarget` is used in 20 places, but there are 49 pressables and 0 `hitSlop`. | grep | The primitive from #1 applies `minHeight: touch.minTarget` and uses `hitSlop` for small icons without enlarging them. |
| 5 | P2 | **Abrupt content appearance.** There is no entrance animation at all (0 uses of `Animated`/`LayoutAnimation`): reading cards, check result, alert banner and connection stages appear all at once. | grep | Fade and 8 px offset over 200-250 ms with ease-out (`cubic-bezier(0.23,1,0.32,1)`), faster exit (≈150 ms). Only on infrequent events: banner, check result, stages. Never on live readings that change every second. |
| 6 | P2 | **The system "Remove animations" setting is not respected.** There is no `isReduceMotionEnabled`. | grep = 0 | `useReducedMotion` hook (`AccessibilityInfo`). With the option on, opacity only and no offset. Mandatory if #5 is done. |
| 7 | P2 | **System font scaling not reviewed.** There is no `maxFontSizeMultiplier`, and the large Orbitron values (24-48) may overflow the cards with the font at 130 %. | grep = 0; (unverified visually) | Test with `adb shell settings put system font_scale 1.3` and cap the multiplier only on the large numeric values. |
| 8 | P3 | **Haptics without semantics.** Only `Vibration.vibrate(ms)` is used, for alerts and startup. Actions with a result (DTCs read, check finished) give no tactile confirmation. | `useAlertMonitor.ts:43`, `useHealthCheck.ts:108` | Optional: `expo-haptics` (an Expo dependency, with no native code of its own) for success/error. Always as a complement to visual feedback. Needs your approval because it is a new dependency. |
| 9 | P3 | **Loading states with a bare `ActivityIndicator`** (4 files) versus empty or error states, each with its own style. | grep | A `ui/StateView` component (loading / empty / error + action) to make them uniform. |
| 10 | P3 | **Predictive back and edge-to-edge** on Android 14+. | (unverified) | Check on a device. Depends on SPEC 0055 (Expo upgrade). |

## Explicitly discarded

- Reanimated and gestures: there are no drags or sliding sheets to justify it. The `Animated` API with `useNativeDriver` is enough for opacity and transforms.
- Animating tabs, scroll, Settings switches or live values.
- Impeccable's 62 deterministic rules (they are for HTML/CSS) and any palette or typography change: Revlink stays.

## Phase 2 proposal (committable steps)

Status 2026-12-01: steps 1-5 done. Step 5 on emulator (API 34, ddc34): font at 130 % -> fixed the pill overlap in VehicleInfoCard and the clipping of "Diagnóstico" in the bar (cap 1.15); "Remove animations" without errors; edge-swipe back works correctly. Step 6 done: `expo-haptics` (success/error on readings and check; verified in the emulator's `dumpsys vibrator_manager`). Pending: the feel of press/entrance on a real phone (manual verification by the user).

1. `ui/PressableScale` + migration of the 49 pressables (#1, #3, #4).
2. Typography: literals → tokens + prohibition test (#2).
3. `useReducedMotion` + entrance animations on banner, check and stages (#5, #6).
4. `StateView` (#9).
5. On-device review: font at 130 %, predictive back and feel of the animations (#7, #10). **Manual verification by the user.**
6. Optional: haptics (#8).
