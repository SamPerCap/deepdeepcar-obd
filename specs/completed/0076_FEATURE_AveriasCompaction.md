# SPEC 0076 — Averías compaction

Status: completed 2026-12-07 (AC4 pending manual user verification) · Estimated effort: S (half a day) · Depends on: 0075 (commit 5c72495) · Analysis: `docs/research/2026-12-07_ui_architecture.md` §2.4, §4.2, §5.3 (COCHE > Averías wireframe), §7 · Followed by: 0077 (advanced tools + Ajustes cleanup)
Validation: /prompt-score 8/10 (clarity 9, specificity 9, context 8, actionability 9, scope 8), 2026-12-07.

## Objective

After a fault read with 5 units, a freeze frame and 10-20 mode 06 rows, the «Averías» segment is 4-6 screens long and mixes six kinds of output in one card (§4.2). This SPEC compacts it so the first viewport shows the read button, the summary with «Qué hago ahora» and the units that have faults. Only presentation changes: `readDtcs`, `quickRead` and the report store are untouched.

## Requirements

- **RF1 — Own component.** `DtcSection` moves from `screens/HealthScreen.tsx` to `components/DtcSection.tsx`. It shows the **last read from `health_report_store.dtc`** (written by this read and by Resumen's quick read), so switching segments no longer hides the result (known gap since 0072).
- **RF2 — Groups.** New pure `lib/unit_dtc_view.ts:splitDtcGroups(groups)` → `{ withFaults, faultless, unread }` (order kept) and `faultCountText(group)` («1 confirmada · 2 pendientes»). Each unit with faults is a collapsible group (`Collapsible`, new `initiallyOpen` prop; open by default) titled «<unit> · <count text>». All faultless units fold into **one line** «Sin averías (N)» whose subtitle names them (collapsed). Units that could not be read fold into one line «Sin leer (N)» (collapsed; each note inside).
- **RF3 — Freeze frame and mode 06 collapsed.** «Condiciones al registrar <DTC>» and «Autodiagnóstico del motor (N)» (subtitle «N fallidas» or «todas correctas») are collapsed groups; their rows are unchanged.
- **RF4 — Glossary in `MoreInfo`.** The glossary lines go into a `MoreInfo` (testID `health-dtc-glossary`) instead of being always visible.
- **RF5 — Per-mode errors** stay visible (they explain an incomplete read).

## Out of scope

Decoding VAG extended data; changing what is read; Resumen and unit detail (0075).

## Acceptance criteria

1. **AC1** `splitDtcGroups` / `faultCountText` tests (faults, faultless, notes, order, singular/plural).
2. **AC2** `DtcSection` tests: a stored report renders without pressing «Leer» (segment switch); unit with faults open with its rows; faultless units in one collapsed line that lists them when opened; unread units line; freeze frame and mode 06 collapsed until pressed; glossary only after opening «Más info»; per-mode errors visible; disabled when it cannot start.
3. **AC3** existing HealthScreen DTC tests updated to the new testIDs; `.\scripts\check.ps1` green.
4. **AC4 — manual user verification**: on the phone, after a full read the first viewport shows the button, the summary and the units with faults.

## Affected files

New `components/DtcSection.tsx` (+ test). Changed `screens/HealthScreen.tsx`, `lib/unit_dtc_view.ts`, `components/ui/SettingsGroup.tsx` (`initiallyOpen`) (+ tests). Docs: `.claude/PROJECT_MAP.md` rows «Fault memory of every unit», «Engine self-test results», «DTC what do I do now», «Coche tab»; `docs/index.html` one row.

## Closing notes

Implemented as specified; the glossary uses the standard «Más info» toggle. AC1-AC3 verified by tests and `check.ps1` (215 suites, 2,824 tests); AC4 is manual user verification. `/code-review` (low): no findings.
