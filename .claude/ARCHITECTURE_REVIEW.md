# ARCHITECTURE_REVIEW — DeepDeepCar

2026-11-28 · commit `868be4f`. Prioritized by cost of working with AI and by what it takes to reach a "polished product". Healthy base: clean layers, small ports, tests next to the source; no god-files in sight (max. 337 LOC, `DevicesScreen.tsx`).

### [P0] Obsolete Expo SDK 49 / React Native 0.72
- **Where:** `packages/mobile/package.json`
- **Evidence:** `expo ^49.0.0`, `react-native ^0.72.0` (2023).
- **Impact:** Google Play requires a recent targetSdk to publish; newer libraries (`fast-check` no, but `expo-print`, `expo-sharing`, notifications, `victory-native`/Skia) target current SDKs. Every new feature drags in incompatibilities.
- **Future blocker:** cannot be published on the Play Store.
- **Fix:** SPEC for a staged SDK upgrade (49→50→…→current), with `expo-doctor` and a real APK build at each step. M-L.
- **Cost of not doing it:** can wait until before 0050 (notifications) or before publishing, no longer.

### [P1] The map scanner does not index TypeScript
- **Where:** `~/.claude/skills/project-onboard/scripts/scan_project.py`
- **Evidence:** it only detected 4 JS files in `docs/design/`.
- **Impact:** `--refresh` and `last-diff.json` do not detect changes in `src/`; the map is maintained by hand.
- **Fix:** add `.ts/.tsx` support to the script (global, not in this repo). S.

### [P1] Duplicate of SPEC 0043
- **Where:** `specs/backlog/0043_*` and `specs/completed/0043_*`.
- **Impact:** the SPEC sanity check (§9) gives false positives.
- **Fix:** delete the backlog copy after diffing them. S.

### [P2] SPECs 0011 and 0017 in `active/` for months
- **Fix:** close with a scope reconciliation or move the pending parts to backlog. S.

### [P2] `sensor_reader.ts` is a singleton with module state
- **Where:** `services/sensor_reader.ts` (`enqueueTransportOp`, `requireSession`).
- **Impact:** the diagnostic features (0046-0049) also need the mutex; if each one builds its own access to the `stack`, serialization breaks (§44).
- **Fix:** expose a single `withTransport(session => …)` entry point and have new features use it. S, when passing through there in 0046.
- **Status (2026-11-28):** `withTransport` has existed since SPEC 0046 and features 0046+ use it; the module state remains.

### [P1] Block E of the 2026-11-29 audit: what remains unverified or half done
Origin: block E (`docs/AUDITORIA_2026-11-29.md`, P1-1/4/5/6/7/9/10), branch `claude/magical-jepsen-6e61bf`.
- **TSI voltage thresholds not measured** (P1-5): `core/constants/voltage_profiles.ts:smart_alternator` (12.2-15.0 V by sustained maximum, alert < 11.8 V for 30 s) is indicative. Default profile `smart_alternator`; it is changed in Settings > Advanced options. Adjust with the first real test. PID 42 is still the module voltage, not the terminal voltage.
- **Fuel cut-off** (P1-6): `fuel_consumption.ts:isDecelFuelCut` uses PID 03 = 04 + commanded lambda >= 1.5 (or MAP < 40 kPa at > 1100 rpm without PID 44). It has not been checked what the EA211 reports in PID 44 during overrun.
- **Calibratable VE** (P1-6): `calibrateVolumetricEfficiency` exists and is tested, but there is **no UI** to enter a refuel and VE is not persisted: the trip still uses `DEFAULT_ENGINE`.
- **Multi-ECU with hardware** (P1-1): ATH1/7DF tested with the simulator and with doubles; a real Vgate with several ECUs, another fill or 29-bit CAN has not been seen. If the adapter rejects ATH1 or ATSH7DF, it continues without headers / via 7E0.
- **P1-10 closed in block F**: `Traffic` in `core/`; the orchestration of `HealthScreen.tsx` moved to `hooks/useHealthCheck.ts`, `hooks/useTripMonitor.ts` and `services/health_actions.ts`.
- **Mutex** (P1-4): priority done (alert > interactive > live) and cancellation of pending items on link loss; it is still a module singleton (see the P2 entry above), not a per-session scheduler.
- **Test noise (pre-existing, not caused by block E)**: `HomeScreen.test.tsx` leaves a real expo-sqlite call after Jest teardown (trace in the `check.ps1` output, the suite passes).

### [P2] Block F of the 2026-11-29 audit (engineering quality): what remains
Origin: block F (`docs/AUDITORIA_2026-11-29.md`, P1-24/P1-25 + coverage), branch `claude/loving-lamarr-fa5325`.
- **CI not yet run**: `.github/workflows/ci.yml` (type-check + lint + jest with 80 % threshold) debuts with the first push to main; it has not been seen running on GitHub.
- **Frozen backend is still a workspace**: outside `type-check` and CI, but `npm ci` still installs its dependencies (typeorm, noble, pg). Removing it from `workspaces` lightens things, at the cost of losing `check.ps1 -Backend`.
- **Minimal ESLint**: no Prettier or style rules; `no-control-regex` disabled on one line on purpose (`elm327_codec.ts:CONTROL_BYTES`).
- **Intermittent test**: `usePinnedWidgets.test.tsx` failed 1 of 4 full runs with real expo-sqlite (`SQLite.js:37`); probable teardown leak from `HomeScreen.test.tsx` (see the block E entry). Passes in isolation.
  - **Status 2026-11-30 (UI step 6)**: cause identified in step 5: jest-expo leaves `ExpoSQLite.exec` resolving `undefined` and `SQLite.js:37` does `nativeResultSets.map(...)` inside a `.then`; the ownerless rejection, triggered by the logger's deferred flush, lands in whichever test is running (`replay_integration.test.ts`, `usePinnedWidgets.test.tsx`). Fix: empty result set mock in `jest.setup.ts` + queue cancellation in `jest.after-env.ts`. No test calls `jest.resetModules`/`isolateModules`, so the native module patch is not lost. Verified: `check.ps1` 3/3 green, the first one right after `npm install` in a fresh worktree, with no `SQLite.js`/`torn down` traces. If it reappears, reopen with the full log.

### [P3] English translation (2026-12-02): what stays in Spanish
Origin: translation of the repository to English (branch `claude/quizzical-wescoff-c583dd`).
- **`packages/backend` not translated**: frozen reference code; its comments, tests and `public/` web UI are still in Spanish. Translate only if logic is copied from it into mobile (translate the copied part).
- **Possibly UI, kept in Spanish**: a few thrown messages whose reach to the screen was not traced: `services/connection_flow.ts` ('NO DATA: la centralita no respondió a 01 00'), `services/report_export.ts` ('Nada que exportar…'), `services/sensor_reader.ts` (`NoActiveSessionError`), `hooks/useTripMonitor.ts` (airflow/MAP error), `infrastructure/simulation/simulated_ecu_pipe.ts` ('enlace perdido…'). If any is only logged, translate it and its assertions together.
- **Spanish file names on disk**: `docs/design/Diseño-UI-telemetría-OBD/`, `docs/AUDITORIA_2026-11-29.md`, `docs/GUIA_LOGS_PRUEBA_EN_COCHE.md`, `docs/ui-baseline/**/NOTAS.md`, `assets/traces/demo_gasolina.json`, some SPEC file names (`…_Fase4`, `…_Auxiliares`). Renaming them would break links; left as is.

### [P3] SPEC 0056 leftovers (catalog J1979 correction)

- Readings and recordings stored before 2026-12-03 for the re-decoded PIDs (14-1B, 22-2B, 2D, 2E, 32, 43, 44, 47, 4D/4E, 50, 55/57/58) keep the old (wrong) scale; not migrated (single user).
- A widget pinned as `PID:20` before the fix no longer resolves: it is hidden but still counts towards the 3-widget limit. Unpinning needs a cleanup of refs that `getDisplayMeta` cannot resolve (code review finding, skipped as unlikely).
- `docs/PROJECT_METADATA.json` was already stale (August counts) and was not refreshed by SPEC 0056.

### [P3] SPEC 0065 leftovers (exploratory DID sweep)
Origin: /code-review of SPEC 0065 (2026-12-07), findings skipped on purpose.
- **Units left in 10 03**: a unit that accepted 10 03 for the protected re-probe keeps its TesterPresent keep-alive until the link drops or the Explorer unmounts (same as SPEC 0057's retry). Fix if the extra 3E traffic shows up in a real trace: dispose the sweep's non-engine handlers after the run.
- **`did_sweep_chunks` grows**: every run segment (and every «Empezar de cero») appends rows and the bundle exports all of them. Fine for a few runs; prune on rescan if bundles grow.
- **Discovery vs sweep**: they are mutually exclusive only through the Settings UI (`SettingsScreen` refuses discovery while `useDidSweepStore.running`; the section disables «Explorar» while discovery runs); a future caller of `runDiscovery` elsewhere must keep that rule (both rewrite `discovered_codes`).

### [P2] SPEC 0085-0087 leftovers
- **Battery test not verified on the car**: thresholds, `AT RV` accuracy and rate, and behaviour after an adapter reset (SPEC 0087 AC11).
- **Imported fault texts only partly read**: mostly machine translated, no full review of the composed texts (SPEC 0086, «Spanish quality»).
- **Tables CI cannot rebuild**: `vag_candidate_catalog.json` and the two imported fault tables need a Caruspex checkout; run their scripts by hand after editing the decisions or the overrides.
