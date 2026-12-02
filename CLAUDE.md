# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# DeepDeepCar — OBD II Scanner (Android app, TypeScript)

Cross-cutting rules (workflow, git, models, map contract) come from `~/.claude/CLAUDE.md`. Only DeepDeepCar-specific rules are kept here. Evidence and narrative for each rule: `docs/LESSONS.md §N`.

⚠️ **Git**: this project has a commit override — see "Deviations from the global rules" at the end.

**Public repository** (GitHub `SamPerCap/deepdeepcar-obd`, the working repo since 2026-12-02; the private `SamPerCap/DeepDeepCar` is no longer developed). Everything committed is world-readable:
- Never commit real-car data: diagnostic bundles (`ddc-bundle-*.json`), traces/recordings, real VINs, real BLE MAC addresses or device/network names from the user's surroundings, GPS, screenshots of personal devices. Test fixtures use invented values (VIN `…000001`, MAC `02:00:00:00:00:0N`); a real capture used as an oracle is anonymized first.
- Never commit personal paths (`C:/Users/<name>/…`), emails other than the commit author, Claude memory files (`.claude/memory/`), local tool config (`.claude/launch.json`, `.claude/settings.local.json`), keys, tokens or keystores.
- Before each push: `git diff --cached` reviewed for the above.

**Map**: `.claude/PROJECT_MAP.md` (routing table; read it before opening code). The scanner does not index TS: the map is maintained by hand when closing each task. Debt: `.claude/ARCHITECTURE_REVIEW.md`.

## History and current decisions

- **2026-07-10** — renamed from "Coche" to "DeepDeepCar" (folder, GitHub repo and npm scope `@deepdeepcar/*`).
- **2026-07-11** — **npm** is the official package manager (previously Yarn Berry): `corepack`/Yarn require admin rights in `C:\Program Files\nodejs\`, not available in agent sessions. `package-lock.json` is committed.
- **2026-07-21** — **pivot to Android APK only** (`packages/mobile` is the only product). Nothing is served over browser/LAN, but everything built for the web track (SPECs 0012-0021: Revlink design system, tokens, topnav, pinnable widgets, advanced view, settings/discovery) is **ported** to Android. `packages/backend/src` stays frozen as a source of domain logic (UDS/ELM327, ODX, discovery, `CodeDiscoveryService`) that is **copied** into `packages/mobile/src` on demand (SPEC 0024 pattern); it is not deployed. Discovery runs on-device, with no HTTP. Current plan: `specs/ANDROID_MOBILE_ROADMAP.md`. `PROJECT_DEFINITION.md` (v1.0) is the original design, now superseded.
- **2026-07-22** — product redefined as generic telemetry: it discovers on-device the PIDs/DIDs the ECU supports, identifies them against a bundled offline catalog (SAE J1979 + OEM-curated entries, SPEC 0032 and extensions 0040-0043) and shows live telemetry. VAG (Seat Ibiza 6F) is the first curated catalog, not the target.

**Hardware**: Vgate iCar Pro (BLE 4.0, `react-native-ble-plx`); ELM327 serial fallback.

**Docs site**: `docs/index.html` is updated according to the global rule. Any mention of an HTML tag in prose must be escaped (`&lt;tag&gt;`): a literal unclosed `<title>`/`<script>` silently swallows the rest of the document without an error; verify with `document.querySelectorAll('section').length` in a real browser (§23).

## Commands

From the root (npm workspaces: `backend`, `mobile`, `shared`):

```bash
npm install
npm run test:mobile          # = npm run test --workspace @deepdeepcar/mobile
npm run test:backend
npm run type-check           # tsc --noEmit in mobile + shared (backend: type-check:backend)
npm run lint                 # ESLint in mobile, --max-warnings 0 (CI: .github/workflows/ci.yml)
npm run dev:mobile           # expo start
npm run android --workspace @deepdeepcar/mobile   # expo run:android
```

**PowerShell scripts** (`scripts/`, from the root; they force JDK 17 and recreate `local.properties`, §38): `.\scripts\check.ps1 [-Backend] [-Bundle] [-Fast]` (type-check + lint + tests with coverage threshold), `.\scripts\build-apk.ps1 [-Debug] [-Prebuild] [-Install]` (APK to `dist\DeepDeepCar-<version>-<sha>-<variant>.apk`), `.\scripts\dev.ps1 [-Avd X] [-MetroOnly]` (`expo run:android` on a USB phone or emulator; no Expo Go because of the native BLE module).

`npm run build --workspace @deepdeepcar/mobile` is `expo export` (JS bundle), it does **not** produce an APK. The APK comes from `expo prebuild --platform android --clean` + `gradlew assembleDebug|assembleRelease` in `packages/mobile/android` (or `eas build --platform android`).

**Tests on Windows + Git Bash**: the `npx jest` shim fails; invoke the binary by path from each package's cwd, and run them separately (§1):

```bash
cd packages/mobile  && ../../node_modules/.bin/jest.cmd --silent
cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
# a single test:
cd packages/mobile && ../../node_modules/.bin/jest.cmd src/hooks/useConnection.test.ts -t "test name"
```

Mobile tests are Jest + `@testing-library/react-native`, colocated next to the source (`Foo.tsx` + `Foo.test.tsx`).

## Architecture of `packages/mobile/src`

Clean Architecture; dependencies point toward `core/`.

- `core/` — pure domain: `value_objects/` (e.g. `sensor_definition`), `interfaces/` (ports such as `code_catalog_repository`), `constants/`, `exceptions/`.
- `application/services/` — use cases; `code_discovery_service.ts` is the discovery ported from the backend.
- `infrastructure/` — adapters: `ble/`, OBD/UDS scanners (`obd_pid_scanner.ts`, …), DID codecs, ODX formulas (`odx_formula_loader`/`odx_translator`), and the **bundled catalog** (`obd_standard_catalog.json` + `sensor_catalog_loader.ts`/`sensor_catalog_schema.ts`, validated with zod).
- `services/` — session/device wiring (`connection_session.ts`, `ble_scanner`, `ble_permissions`, `device_repository`).
- `db/` — SQLite via `expo-sqlite` (`schema.ts`, `database.ts`).
- `store/` — zustand (`device_store`, `widget_store`). `hooks/` — React bridge (`useConnection`, `useLiveReadings`, `useIdentifiedCatalog`, `useAutoRefresh`).
- `lib/` — pure presentation logic (code identification, log/discovery views). `theme/tokens.ts` — Revlink tokens. `config/` — discovery options.
- `screens/` + `navigation/RootNavigator.tsx` + `components/` — UI.

`packages/shared` contains shared types/DTOs; `packages/backend` is reference only (see pivot).

## Conventions

- Files are `snake_case.ts` (React components/screens in `PascalCase.tsx`), classes PascalCase, constants UPPER_SNAKE_CASE.
- Commits: `[SPEC NNNN] …`, `[DOCS NNNN] …`, `[FIX] …`, `[MOBILE] …`, `[REFACTOR] …`.
- Language: code, comments, docs and commit messages are in English; only the app's user-facing UI text stays in Spanish.

## SPEC workflow

- SPECs live in `specs/{backlog,active,completed}/NNNN_*.md` (the folder names stay in use for the SPEC flow), size S/M (hours to 1-2 days), with "Estimated Effort"; validate with `/prompt-score` (≥7/10) before implementing.
- **Mandatory sanity check**: confirm that `specs/{backlog,active}/<NNNN>_*` exists here and that the title fits; BetterBus numbers independently (§9).
- **Spike/hardware SPEC**: separate in `## Scope reconciliation` what is deterministic (implemented headless) from what requires hardware (deferred, confirmed with the user); the SPEC stays partial in `active/` (§8).
- Pending proposal to confirm: diff "Affected Files" against the real tree before moving to `completed/` (§6).

### Design
- Hand-computed examples used as test oracles: compute them programmatically (§14).
- When changing a shared function/module, grep **all** its callers in `src/` and their tests (§35, §36); if you introduce a mutex/queue over a DI-injected resource, also grep whoever holds direct references to the resource (§44); if you change the **content** of a shared constant, check tests with hardcoded literals of it (§45).
- Housekeeping functions (purge/retention): the design fixes their production call-site (§36).
- If the design already prescribes a cheap mitigation for a concrete risk, apply it from the start (§4).

### Tests and review
- UI runtime ACs (per-frame performance, look, real device) are marked "**manual user verification**" from the start (§7).
- jsdom + ts-jest transforming `.js`: dedicated tsconfig on disk, not inline (§11).
- `/code-review` of IO wiring (loops, timers, connections, charts): look for leaks and cleanup on unmount (§12).

### Android build
- After `expo prebuild --clean`, recreate `packages/mobile/android/local.properties` with `sdk.dir=<path with />` before Gradle (misleading symptoms if missing). In piped background builds, check `${PIPESTATUS[0]}` (§38).

### Files
- After a `mv`/rename done by an agent, verify the destination; if it "disappears", inventory the source directory (§46).

### Documentation on close
- Delta features: a row in the parent SPEC's table in `index.html`, not their own section+nav. Verify `index.html` in a real browser (Mermaid v11, §10).
- Mark `[x]` only what is verified by tests; **never** `[x]` an AC that says "manual user verification" without that real verification (§32).
- `PROJECT_METADATA.json`: test count per source without double counting (§15), `coverage_percent` from a real `jest --coverage` (§26), and rollups (`specs.total`, `code.total_tests`) checked with `node -e` (§36).

Additional quick context: `docs/CLAUDE_DIGEST.md`.

## Deviations from the global rules

- **Git — deliberate user override (2026-07-10)**: in DeepDeepCar (and BetterBus) Claude MAY run `git commit`/push without per-step confirmation. Does not apply to other projects.
  - Safeguards remain: review `git status`/`git diff`, list explicit files, no `--no-verify`/`--amend`/`push --force` unless explicitly requested.
  - Verify `git rev-parse --is-inside-work-tree` first; if there is no `.git`, warn the user.
  - **Main session only, after its own verification; never subagents** (SPEC 0027 incident, commit `8aa454c`; §33).
