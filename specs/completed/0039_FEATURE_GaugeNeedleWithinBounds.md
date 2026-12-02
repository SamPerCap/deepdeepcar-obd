# SPEC: The Gauge needle must not leave the canvas at the range extremes

## Objective
Make the needle of the 270° `Gauge` never be drawn outside the SVG `viewBox` for any `[min, max]` value (out-of-range ones are already clamped), fixing the visual bug reported on hardware.

## Problem/Context
UI bug found testing the APK against real hardware (Vgate + car, 2026-07-30): in the circular analog-tachometer-style gauge, **the needle leaves the gauge**. It is the (visual) CA5 left open by SPEC 0035.

Root cause verified in `packages/mobile/src/components/Gauge.tsx`:
- The needle (`NEEDLE_LENGTH = 70`, center `CX=CY=100`) sweeps from -135° to +135° (270° arc). At the extremes (low/high values -> needle pointing downwards, ±135°) the tip falls at `y = CY + 70·cos(45°) ≈ 149.5`.
- But the canvas is `<Svg width={200} height={120} viewBox="0 0 200 120">` (`Gauge.tsx:40`): only 120 tall. The lower part of the sweep (y ≈ 120–150) is **outside the viewBox** -> the tip is clipped/leaves. The value IS clamped to `[min,max]`; the failure is purely that **the canvas does not contain the full needle sweep**.

Sweep extent (center 100,100; length 70): x ∈ [30, 170] (at ±90°), y ∈ [30, 149.5] (top at 0°, bottom at ±135°). The viewBox must contain that rectangle.

## Functional Requirements
- [x] RF1: Extract the needle geometry into **exported** pure functions reused by the component (DRY + testable): the angle by value and the needle tip in viewBox coordinates. The component stops computing the angle inline and uses the function. **Done**: `needleAngleDeg`, `needleTip`, `GAUGE_GEOMETRY`, `GAUGE_VIEWBOX` exported; the component uses `needleAngleDeg`.
- [x] RF2: Size the SVG `viewBox`/size to **contain the full sweep** (the tip stays inside for every `[min,max]`), keeping the 270° style (min->-135°, mid->0°, max->+135°). Expose the viewBox dimensions as a constant so they can be asserted. **Done**: `viewBox="0 20 200 140"` (previously `0 0 200 120`); the tip (max y 149.5) stays inside [20,160].
- [x] RF3: Keep EVERYTHING else intact: central hub, no-data state (`—`, no needle drawn), value clamp, token colors (`colors.accent`/`colors.muted`), `testID="gauge"`/`gauge-value`, and the value+unit text. The existing `Gauge.test.tsx` tests (smoke, no-data, retheme) stay green unchanged. **Done** (3 previous describes intact and green).

## Non-Functional Requirements
- Pure presentation; zero new deps; zero public API changes except the new geometry exports (additive). Revlink system intact.
- The Gauge is used in `TelemetryWidgetCard` (grid/advanced) and in `DashboardScreen` (detail) — the SVG size change applies to both; verify it does not break their tests.

## Acceptance Criteria
- [x] CA1: for `value ∈ {min, max, midpoint, and out-of-range values (which get clamped)}` over several ranges, the **needle tip stays inside the viewBox** (test on the exported geometry function: `0 ≤ tipX ≤ width`, `viewBoxMinY ≤ tipY ≤ viewBoxMinY+height`). **Verified by test** (20 cases: 4 ranges x 5 values).
- [x] CA2: the angle maps `min->-135°`, midpoint->`0°`, `max->+135°`, and clamps values outside `[min,max]` (test). **Verified by test** (6 cases, including min===max).
- [x] CA3: the whole mobile suite stays green; existing `Gauge.test.tsx` intact; typecheck clean. Grep of Gauge consumers (`TelemetryWidgetCard`, `DashboardScreen`) confirmed with no regression. **Verified by the orchestrator**: 60 suites / 583 tests green, `tsc --noEmit` EXIT 0, 92.37% coverage.
- [ ] CA4 (manual, user verification): on device, the needle is seen **inside** the gauge over the whole range (idle and high), also closing 0035 CA5. **PENDING — user's visual verification on the new APK (§32); on confirming it, 0035 CA5 also closes.**

## Architectural Constraints
- Pure presentation component; geometry in testable pure functions (SRP). Zero domain logic.

## Affected Files (planned)
- `packages/mobile/src/components/Gauge.tsx` (MODIFIED — geometry extracted + sized viewBox)
- `packages/mobile/src/components/Gauge.test.tsx` (MODIFIED — adds geometry CA1/CA2; keeps the existing ones)

## Dependencies / order
- Closes the pending (visual) CA5 of SPEC 0035. Independent of the rest. Trivial and without domain risk.

## Estimated Effort
- [X] S — geometric fix of a component + invariant tests; expected agent wall-clock range 15-30 min (`docs/LESSONS.md §2`).

## prompt-score calibration notes (self-assessment)
- Clarity 9 (bug with quantified root cause) · Specificity 9 (file:line, exact geometry, computed sweep extent) · Context 9 (where it comes from, which CA it closes) · Actionability 9 (clear testable invariant) · Scope 9 (minimal S). **Score ≈ 9.0/10 -> PASSES.**

## Retrospective

**Result**: green first time, 0 deltas. Suite 557->583 (+26), typecheck EXIT 0, coverage 92.37%.

**Origin**: first bug born from the user's manual verification on device (hardware session 2026-07-30, CA5 of 0035). The user described the symptom ("the needle leaves the circular gauge") and the orchestrator quantified the cause (270° sweep with tip at y≈149.5 in a viewBox 120 tall) BEFORE orchestrating -> contract with exact geometry.

**Design decision**: extract the geometry into exported pure functions (`needleAngleDeg`/`needleTip`/`GAUGE_VIEWBOX`) instead of only touching the viewBox magic number. This turns a visual fix "not verifiable headless" into a **testable invariant** ("the tip never leaves the viewBox over the whole range"), which is the only net before the manual visual verification (§12: wiring/geometry that the normal suite did not cover). The height fix (120->140, viewBox `0 20 200 140`) is backed by 20 position cases + 6 angle cases.

**Live rules**: none new. Confirms "turn the visual into a testable pure invariant when you can" (§12 pattern) and right-sizing (S feature orchestrated with a light contract). No new entry in `docs/LESSONS.md`.

**Closes**: its own CA4 and, after the user's verification on the new APK, CA5 of SPEC 0035 (visual bug of the sensor detail).
