# SPEC: Clean up VIN and License plate in the vehicle hero (remove dead placeholders)

## Objective
Remove from the vehicle hero the "VIN" and "Matrícula" (License plate) meta-chips, which always show a hardcoded `"—"` not wired to any real reading, so as not to show empty/inert data to the user even when there is an active link.

## Problem/Context
UI bug found testing the APK (2026-07-26): in the main panel, with the badge on "Enlace activo" (Active link), the **VIN and the License plate always show as `—`**.

Root cause verified in code: in `packages/mobile/src/components/VehicleInfoCard.tsx:76-78` the meta-chip row is:
```tsx
<MetaChip label="Plataforma" value={platform} valueTestID="vehicle-platform" />
<MetaChip label="VIN" value="—" />
<MetaChip label="Matrícula" value="—" />
```
VIN and License plate have their `value` hardcoded to `"—"` — they were never wired to any data source, so regardless of the connection state: always empty.

Decisions (confirmed with the user, 2026-07-26):
- **License plate: remove.** It is not obtained from the ECU — it is administrative data that the ECU does not know. It makes no sense to reserve a chip for it.
- **VIN: remove the dead placeholder for now.** Consistent with the project rule of not showing fake/simulated data (same line as the no-data gauges fix). The VIN **is** obtainable from the vehicle (OBD Mode 09 PID 02 / UDS DID `F190`), but wiring it to a real reading is a separate **future feature**, NOT part of this bugfix.

Context for the Architect (not part of this bug): the vehicle name and platform shown by the hero are also hardcoded constants in `HomeScreen` (`VEHICLE`/`PLATFORM`), not read from the car — noted in case vehicle identity is generalized in the future, but out of scope here.

## Functional Requirements
- [x] RF1: Remove the "Matrícula" chip from `VehicleInfoCard` (`VehicleInfoCard.tsx:78`). **Done.**
- [x] RF2: Remove the "VIN" chip with its `"—"` placeholder (`VehicleInfoCard.tsx:77`). It is not replaced by a real reading in this SPEC. **Done.**
- [x] RF3: Keep the "Plataforma" chip (real value via prop) and the rest of the hero (silhouette, link badge, name) intact. **Done** (only the 2 VIN/Matrícula lines were removed; Plataforma with `valueTestID="vehicle-platform"` intact).
- [x] RF4: Record in the SPEC's own text (notes section) that the real VIN (Mode 09 PID 02 / UDS F190) is a future feature, so the idea is not lost. **Done** ("Future feature note" section at the bottom).

## Non-Functional Requirements
- Pure presentation: `VehicleInfoCard` remains props-in/JSX-out, with no new logic or reads. Revlink design system intact (only two chips are removed).
- Zero new dependencies. No data or navigation changes.

## Acceptance Criteria
- [x] CA1: `VehicleInfoCard` no longer renders any "Matrícula" or "VIN" chip (nor its `"—"`); it does render "Plataforma" with its value. **Verified** (grep: zero `VIN`/`Matrícula`/`"—"` in the component; `vehicle-platform` kept).
- [x] CA2: no hardcoded `"—"` remains as a meta-chip value in the component. **Verified** (clean grep).
- [x] CA3: the whole mobile suite stays green; `VehicleInfoCard.test.tsx` is updated removing/adjusting the assertions that depend on the VIN/Matrícula chips, and no orphan test referencing them remains. **Verified**: 60 suites / 557 tests green, `tsc` EXIT 0. The test did NOT assert anything about VIN/Matrícula (nor about the Plataforma value), so there were no orphan assertions to remove — confirmed with grep before editing.
- [x] CA4 (manual, user verification): in the Home hero, empty VIN and Matrícula no longer appear. **VERIFIED by the user (real device, 2026-07-30): the hero no longer shows VIN or Matrícula. CA closed.**

## Architectural Constraints
- Pure presentation component (same pattern as the rest of `packages/mobile/src/components`).
- Purely UI change: zero domain logic, zero new services/hooks.

## Affected Files (planned)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFIED — remove 2 chips)
- `packages/mobile/src/components/VehicleInfoCard.test.tsx` (MODIFIED — assertions)

## Dependencies / order
- Independent of 0036 and 0037. Trivial and risk-free; can be orchestrated at any time.

## Estimated Effort
- [X] S — remove two chips from a presentation component + update its tests; expected agent wall-clock range 15-30 min (`docs/LESSONS.md §2`).

## prompt-score calibration notes (self-assessment)
- Clarity 9 (what is removed and why, in one sentence) · Specificity 9 (exact file:line of the three chips) · Context 9 (user decision recorded; why license plate does not exist and VIN does but is future) · Actionability 9 (mechanical change with no pending decisions) · Scope 9 (minimal S). **Score ≈ 9.0/10 -> PASSES.**

## Future feature note (do not implement in this bugfix)
Read the **real VIN** of the vehicle and show it in the hero: OBD-II **Mode 09 PID 02** (VIN, multi-frame ISO-TP response) or **UDS DID `F190`**. Requires multi-frame ISO-TP reassembly (today out of scope in the codec) — a candidate for its own SPEC when multi-frame is tackled.

## Retrospective

**Result**: green first time. Pure presentation change (remove 2 lines of JSX), suite 557/60 green unchanged, typecheck EXIT 0, coverage 92.33% (no material change).

**Process decision — right-sizing (Orchestration Efficiency Policy, GLOBAL v1.2)**: being a genuine **S** feature, zero design decisions and mechanical, it was orchestrated **inline** (the Opus 4.8 orchestrator makes the change directly) instead of launching the 5-agent fleet + persisted contract + Tests/Dev in parallel. Launching cold-start sub-agents to remove 2 lines is exactly the "meta" overhead the policy prevents (the SPEC 0011 retrospective measured ~58% of tokens in meta for an S feature). Quality discipline was kept: call-site grep before editing, verification of suite+typecheck+coverage, and the same Docs/RF-CA marking pipeline. A datapoint supporting the policy of scaling agents to size.

**Sanitation note**: the `VehicleInfoCard.test.tsx` test did not assert anything about the VIN/Matrícula chips (nor about the Plataforma chip value) — confirmed with grep before editing, so CA3 ("remove orphan assertions") was met without touching the test. A good reminder to verify the real test->code dependency before assuming "the test has to be updated".

**Live rules**: none new to CLAUDE.md or `docs/LESSONS.md`. Confirms the Orchestration Efficiency Policy (scale to size) and the grep-before-assuming habit.

## Backlog status
With this SPEC, `specs/backlog/` is **EMPTY**. Global pending: the manual hardware verifications (CA5/CA4) of 0024/0011/0017/0035/0036/0037/0038 and the hardware SPECs 0011/0017/0024 that await a session with the car.
