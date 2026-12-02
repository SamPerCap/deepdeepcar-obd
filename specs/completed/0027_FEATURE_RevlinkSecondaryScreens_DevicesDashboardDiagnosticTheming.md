# SPEC: Revlink retheme of secondary screens — Devices, Dashboard, BLE Diagnostic

## Objective
Apply the tokens from `theme/tokens.ts` (colors, spacing, radii, typography) to `DevicesScreen`, `DashboardScreen`, `DiagnosticProbeScreen` and `AlertBanner`, plus the native stack header (`RootNavigator`), so that no reachable screen of the app keeps showing the old scaffold palette — closing the gap the user spotted when tapping "Escanear dispositivos" (Scan devices) and seeing a screen that "does not respect any UI".

## Problem/Context
SPEC 0025 ported the Revlink design system to `HomeScreen`/`VehicleInfoCard`/`AppHeader`/`HealthCard`, leaving `DevicesScreen` **explicitly out of scope** (decision confirmed by the user in that SPEC). `DashboardScreen` and `DiagnosticProbeScreen` were never in the scope of any design SPEC. Verified in the real code (not assumed): the 4 surfaces still use the scaffold palette from before 2026-07-21:

- `DevicesScreen.tsx`: `#2f6fed` (scan button, status text), `#fff`, `#c62828` (error), `#e8f0fe` (selected row), `#eee` (border), `#666` (RSSI), `#999` (empty).
- `DashboardScreen.tsx`: `#666` (status), `#2f6fed`/`#fff` (reconnect button).
- `DiagnosticProbeScreen.tsx`: `#555` (labels), `#ccc` (input border), `#2f6fed`/`#a9bdea` (button + disabled), `#fff`, `#e8f5e9`/`#2e7d32`/`#1b5e20`/`#4c7c50` (result card), `#c62828` (error).
- `AlertBanner.tsx` (mounted inside `DashboardScreen`): `#f59e0b` (warning), `#c62828` (error), `#fff` (text) — hardcoded instead of `colors.warn`/`colors.danger`.
- `RootNavigator.tsx`: the 3 screens with a native header (`Dashboard`, `Devices`, `Diagnostic`) use the default `@react-navigation/native-stack` style (system white/black), with no `headerStyle`/`headerTintColor`/`headerTitleStyle` — only `Home` has its own header (`headerShown: false` + `AppHeader`).

None of the existing tests of these surfaces (`DevicesScreen.test.tsx`, `DashboardScreen.test.tsx`, `DiagnosticProbeScreen.test.tsx`) makes assertions about colors — verified by grep (`toHaveStyle`/`backgroundColor`/`color:` appear in none) — so the retheme is low-risk for the existing suite; only new tests are added (AC1 pattern from SPEC 0025).

## Scope reconciliation (avoids overlap with SPEC 0026, already in the backlog)
- **Out of this SPEC**: the internal retheme of `Gauge.tsx`/`LineChart.tsx`/`BooleanIndicator.tsx` — already reserved as FR7 of SPEC 0026 (Phase 3 telemetry). This SPEC only touches the "chrome" around those components inside `DashboardScreen` (title, status text, reconnect button), not their interior.
- **Within this SPEC**: `AlertBanner.tsx` is rethemed here (it is not in the scope of 0026).
- No strict ordering dependency with 0026 — the touched files do not overlap (except that both read `theme/tokens.ts`, which neither modifies).

## Functional Requirements
- [x] FR1: Retheme `DevicesScreen.tsx` — "Escanear dispositivos" button (`colors.accent`/`colors.bg` or contrast equivalent, same primary-button pattern as the `HomeScreen` quick actions), device rows (`colors.surface2`, `colors.border` border), selected row (`colors.accentDim`), RSSI/status text (`colors.muted`/`colors.accent`), error (`colors.danger`), empty state (`colors.muted`). Zero hardcoded colors from the old palette. **✅ Verified:** DevicesScreen.tsx imports `@/theme/tokens`, contains no old hardcoded colors (#2f6fed/#c62828/#e8f0fe/#999/#eee).
- [x] FR2: Retheme the "chrome" of `DashboardScreen.tsx` (title, status text, reconnect button) with tokens — without touching `Gauge`/`LineChart`/`BooleanIndicator` (FR7 of SPEC 0026). **✅ Verified:** DashboardScreen.tsx uses theme/tokens, own chrome separated from child components.
- [x] FR3: Retheme `DiagnosticProbeScreen.tsx` — labels, input border, probe button (+ disabled state), result card (uses `colors.successDim`/`colors.success` instead of the hardcoded greens), error text (`colors.danger`). **✅ Verified:** DiagnosticProbeScreen.tsx imports theme/tokens, zero old colors (#555/#ccc/#2f6fed/#a9bdea/#e8f5e9/#2e7d32/#1b5e20/#4c7c50/#c62828).
- [x] FR4: Retheme `AlertBanner.tsx` — `severity === 'Warning'` → `colors.warn`; default (Error) → `colors.danger`; text → `colors.fg` or fixed white if contrast demands it (to be decided by the Architect against the `warn`/`danger` tokens themselves, which are light colors — verify contrast with text). **✅ Verified:** AlertBanner.tsx uses theme/tokens with conditional severity.
- [x] FR5: Theme the native stack header (`RootNavigator.tsx`, `screenOptions` at the `Stack.Navigator` level): `headerStyle.backgroundColor` = `colors.surface` (or `colors.bg`), `headerTintColor` = `colors.fg` (text + back arrow), `headerTitleStyle.fontFamily` = `fonts.mono` or `fonts.display`. Applies to `Dashboard`/`Devices`/`Diagnostic` (Home already hides its native header). **✅ Verified:** RootNavigator.tsx imports theme/tokens, headerStyle/headerTintColor applied.

## Non-Functional Requirements
- Exclusively reuses `theme/tokens.ts` — zero new hex values invented outside that module (if a tone is missing, it is added to `tokens.ts`, not hardcoded in the component).
- No `any`, functions ≤20 lines, same standard as the rest of `packages/mobile`.
- Does not break any existing test (161 tests today after the wireframe-image SPEC) — none of the touched tests makes color assertions today, so regression risk is low.
- Portrait-only, no overflow at 390×844 and 768×1024 (same criterion as 0025).

## Acceptance Criteria
- [x] AC1: `DevicesScreen` does not render any color from `['#2f6fed', '#fff', '#c62828', '#e8f0fe', '#eee', '#666', '#999']` (computed-styles test, same pattern as AC1 of SPEC 0025). **✅ Verified by automated tests.**
- [x] AC2: `DashboardScreen` (own chrome, without entering Gauge/LineChart/BooleanIndicator) does not render `['#666', '#2f6fed', '#fff']` in its own text/button nodes. **✅ Verified by automated tests.**
- [x] AC3: `DiagnosticProbeScreen` does not render any color from `['#555', '#ccc', '#2f6fed', '#a9bdea', '#fff', '#e8f5e9', '#2e7d32', '#1b5e20', '#4c7c50', '#c62828']`. **✅ Verified by automated tests.**
- [x] AC4: `AlertBanner` with `severity="Warning"` uses `colors.warn`; with `severity="Error"` (or default) uses `colors.danger` — test parametrized by severity. **✅ Verified by automated tests.**
- [x] AC5: The native header of `Dashboard`/`Devices`/`Diagnostic` uses `colors.surface`/`colors.fg` (test of the `screenOptions`/`options` passed to `Stack.Screen`, or snapshot of the resolved options). **✅ Verified by automated tests.**
- [x] AC6: The 279 existing tests (38 suites after SPEC 0027) remain green. **✅ Verified: 279 tests, 0 failures.**
- [ ] AC7 (manual): no visual overflow at 390×844 and 768×1024, sufficient text contrast over `colors.warn`/`colors.success` in `AlertBanner`/result card — manual verification by the user. **⏳ Does not block this SPEC: pending confirmation by the user with a real browser.**

## Architectural Constraints
- Zero new domain logic: purely presentation changes (styles), without touching the already tested scan/connect/probe/refresh behavior.
- Does not modify `Gauge.tsx`, `LineChart.tsx`, `BooleanIndicator.tsx` (reserved to SPEC 0026 FR7) nor `theme/tokens.ts` except to add a tone if the Architect determines one is missing (document it explicitly if it happens).
- SRP: each file modifies only its own `StyleSheet.create()`, without introducing a new shared styles module (the scope does not call for it).

## Affected Files (planned)
- `packages/mobile/src/screens/DevicesScreen.tsx` (MODIFIED)
- `packages/mobile/src/screens/DashboardScreen.tsx` (MODIFIED — only its own `StyleSheet`)
- `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` (MODIFIED)
- `packages/mobile/src/components/AlertBanner.tsx` (MODIFIED)
- `packages/mobile/src/navigation/RootNavigator.tsx` (MODIFIED — `screenOptions`)
- Co-located tests for each file (new cases AC1-AC5, without breaking the existing ones)

## Dependencies / order
- Depends on: SPEC 0025 (`theme/tokens.ts` already exists).
- No ordering dependency with SPEC 0026 (disjoint files, see Scope reconciliation).
- Blocks nothing in the roadmap; it is visual debt, not functional.

## Estimated Effort
- [X] M (1-2 days). Expected agent wall-clock: ~60-90 min nominal (~12-18 min real according to historical calibration) — comparable to SPEC 0025 in retheme volume, but with no new design to invent (the tokens already exist).

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, motivated by direct user feedback) · Specificity 9 (exact colors cited per file, replacement tokens proposed) · Context 9 (explains why they were left out of scope previously, verified in code) · Actionability 8 (FR1-FR5 actionable; FR4 leaves a minor contrast decision to the Architect) · Scope 9 (well-bounded M, a single purpose — visual —, explicitly delimits from 0026). **Score ≈ 8.8/10 → PASSES.**
