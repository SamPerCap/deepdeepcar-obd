# SPEC: Desktop Web Shell (self-hosted HTML served by Express)

## Objective
Serve a self-hosted desktop application in vanilla HTML/CSS/JS from the existing Express backend (`express.static`), with a **welcome landing page** as the default view and client-side navigation to the different **sections** of the web (welcome, devices, scanning/telemetry…), plus a backend connection status indicator via polling `GET /health`.

## Problem/Context
User decision (2026-07-06): the main UI becomes a **self-hosted desktop web served by the laptop's backend** (same origin as the REST API), instead of the React Native/Expo app — which is **frozen**. Reasons: the backend already runs on the laptop where the dongle is paired; a web served by that same Express is same-origin (direct `fetch`, no CORS, no network hops), with no build step, no frameworks, no APK. This SPEC is the **scaffolding** (shell) on top of which the views of SPECs 0013/0014/0015 are mounted.

## Reconciliation with the current domain (Step 1 — verified against the real code)
- **The backend does NOT yet serve static files**: `packages/backend/src/main.ts` only has `app.use(express.json())`. `express.static` must be mounted pointing to a new directory `packages/backend/public/`.
- **Real routes that must NOT break** when mounting static: `GET /health` (returns `{ status: 'ok' }`, `HealthStatusDTO`), and the `/api/*` routes (`/api/devices*`, `/api/sensors/:id/readings`). `express.static` only serves files existing in `public/` and delegates with `next()` when there is no match, so it does not shadow `/api` or `/health`; even so the mount order is explicitly documented.
- **Health is at `/health`, NOT at `/api/health`** — the connection indicator must point to `/health`.
- **No build step**: HTML/CSS/JS served as-is from `public/`. Zero new runtime dependencies (`express.static` is part of Express, already installed).

## Decisions needed before orchestrating (writer's recommendation; confirm)
- **D1 — Client navigation**: (recommended) simple client-side navigation by **showing/hiding sections** with hash routing (`#home`, `#devices`, `#dashboard`), without reloading and without a third-party router. Alternative: multi-page (several `.html`) — discarded for losing state and duplicating layout.
- **D2 — How the front's vanilla JS is tested**: (recommended) the **pure** JS modules (health ping, helpers) are tested with a new **jsdom jest project** pointing at `packages/backend/public/js/**`; DOM wiring and visuals = manual verification. Alternative: do not test the front and cover only `express.static` with supertest (less coverage). Confirm with the Architect.

## Functional Requirements
- [x] FR1: `main.ts` mounts `app.use(express.static(<publicDir>))` serving `packages/backend/public/`; `GET /` returns `index.html`. `/health` and `/api/*` are not broken (mount order documented).
- [x] FR2: `index.html` with base layout: header ("Coche"), navigation bar with links to the web's **sections** and client navigation without reload (D1). **Welcome** is the default view on load. Shell sections (placeholder for now, filled in 0013/0014/0015):
  | Section | Route (hash) | Content | SPEC |
  |---|---|---|---|
  | Bienvenida (Welcome) | `#home` | Landing: welcome + vehicle info + links to sections | 0015 |
  | Dispositivos (Devices) | `#devices` | Connect/manage the dongle | 0013 |
  | Telemetría (Telemetry) | `#dashboard` | Live sensor scanning (telemetry) | 0014 |
  The list of sections must be **extensible** (adding a future section = one nav entry + one container, without refactoring the shell).
- [x] FR3: Backend connection status indicator: on load and every N s (configurable, e.g. 5s), `fetch('/health')`; shows "Conectado" (Connected) on `200 {status:'ok'}` and "Desconectado" (Disconnected) on failure/timeout, without breaking the page.
- [x] FR4: Own base CSS (no framework): theme, typography, desktop layout. Vanilla `app.js` orchestrates navigation + startup; `health.js` encapsulates the ping (pure testable module, D2).
- [x] FR5: `public/` structure prepared to grow (`public/index.html`, `public/css/`, `public/js/`, `public/js/views/`) with no build step.

## Non-Functional Requirements
- Zero new runtime dependencies; no JS frameworks. JSDoc in every JS module.
- Robustness and simplicity (user priority): a `/health` failure never leaves the page blank nor throws uncaught exceptions.
- Do not break the existing backend tests (green regression).

## Acceptance Criteria
- [x] AC1: `GET /` responds 200 with `text/html` (the `index.html`). *(supertest test)*
- [x] AC2: After mounting `express.static`, an existing `/api/*` route (e.g. `GET /api/devices`) and `GET /health` still respond the same (no shadowing). *(supertest test)*
- [x] AC3: The `health.js` module returns "connected" for a mocked `{status:'ok'}` response and "disconnected" for a rejected fetch/timeout. *(jsdom test + fetch mock, D2)*
- [ ] AC4: **(manual user verification)** When opening the web in the browser, the shell (header + nav) and the status indicator are visible; navigation between views happens without reloading.
- [ ] AC5: **(manual user verification)** Appearance/legibility of the base layout on a desktop screen.

## Architectural Constraints
- **Clean Arch**: the web is an **API consumer**; ZERO domain logic in the front (only presentation + HTTP calls). The `express.static` mount lives in the `api`/`main.ts` layer.
- SRP: one JS module per responsibility (`app.js` navigation/startup, `health.js` ping). Functions ≤20 lines. No `any` (vanilla front: JSDoc types where useful).
- Do not touch `UDSHandler`/services/existing `/api` routes except for the static mount in `main.ts`.

## Affected Files (planned)
- `packages/backend/src/main.ts` (modify) — `express.static(publicDir)` + resolution of the path to `public/`
- `packages/backend/public/index.html` (new) — shell: header, nav, view containers, status indicator
- `packages/backend/public/css/app.css` (new) — base theme/layout
- `packages/backend/public/js/app.js` (new) — client navigation + startup
- `packages/backend/public/js/health.js` (new) — `/health` ping (pure module)
- `packages/backend/tests/integration/web_shell_static.test.ts` (new) — supertest: `GET /` serves HTML, `/api` and `/health` intact
- `packages/backend/tests/unit/web_health_ping.test.ts` (new) — `health.js` with fetch mock (D2; requires a jsdom jest project)
- `packages/backend/jest.config` (modify if D2) — add a jsdom project for `public/js`

## Dependencies / order
- **Prerequisite of 0013, 0014 and 0015** — all of them mount their views on this shell.
- No new libraries.

## Estimated Effort
- [ ] **S** (static mount + shell + health ping; no data views).
- Expected agent wall-clock: ~30-45 min nominal; probable actual ~8-12 min (§4.1: ~4-5x less).

## Path to a modern UI / escape hatches (strategy decision — read before future front SPECs)
The front is chosen as **vanilla + `express.static`** to start fast and without a toolchain, but it is designed to grow into a modern UI (effects, charts, 3D) **without redoing the backend**. The browser's visual capability is identical with or without a framework; the only thing a framework adds is state/component ergonomics at scale. The boundary that protects the future is **the same-origin REST API** — it is the same deployment model any SPA would use.

Evolution levels (each preserves the REST contract; there is no need to adopt them until a concrete requirement calls for it):
| Level | What is added | Toolchain |
|---|---|---|
| 0 (this SPEC) | Vanilla + modern CSS (transitions/transforms/animations) | None |
| 1 | *Drop-in* vendored/CDN libraries: **uPlot/Chart.js** (live charts — already in 0014), **three.js** (car 3D), **GSAP** (effects), **Alpine.js/htmx** (reactivity without build) | None |
| 2 | Build (Vite) + **React/Svelte/Vue** compiling into the same `public/` that Express serves | Vite |

**What to keep so the door stays open** (invariants that all front SPECs respect):
- Front WITHOUT domain logic — pure API consumer (makes it replaceable).
- `api_client.js` (0013) isolated from rendering → survives a framework migration as-is.
- **Pure** render functions separated from transport and state (SRP).
- `public/` modular by section → add/move sections without refactoring.

**Real cost of the jump to level 2** (honest): `api_client.js`, the DTOs and the contracts survive; **only** the render layer is rewritten (the functions that touch the DOM). Business logic is not redone because, by design, it does not live in the front. A bounded, opt-in migration, not a forced one.

## prompt-score calibration notes (writer's self-assessment)
- Clarity 8 · Specificity 9 (real routes/DTOs verified) · Context 8 · Actionability 9 · Scope 8 (well-bounded S). **Score ≈ 8.4/10 → PASSES.**

## Retrospective

**Status**: Completed (2026-07-07). 10th wall-clock calibration datapoint of the project.

### What went well
- D1 (hash routing) and D2 (jsdom jest project) came pre-recommended and justified in the SPEC itself; the orchestrator accepted them without a back-and-forth round with the user.
- The Architect (Opus) ran **first, not in parallel**, to resolve the SPEC's biggest risk (the jest-projects/ts-jest config of D2) before committing Tests/Dev to a contract — a variant of the "exact contracts" pattern also applied to agent ordering.
- Tests (Sonnet) and Dev (Opus), in parallel on disjoint files (`tests/` vs `src/`+`public/`+`jest.config`) against the contract persisted to a file, fit together on the first try — zero Tests/Dev mismatches.
- Review approved without defects (0 blocking) and independently flagged, as a non-blocking nit, the same tsconfig deviation that the orchestrator had already applied — confirms the fix was reasonable.
- Docs verified `docs/index.html` in a real browser (nav connected, no orphan sections, 0 Mermaid errors); the orchestrator reconfirmed the green suite after the Docs pass.
- AC4/AC5 (visual/runtime) deferred from the start to manual user verification, with no attempt to close them headless.

### What went wrong
- **Unbudgeted ts-jest/jsdom configuration spike**: the 1st full run of the suite failed in the new jsdom project (`web`) — `SyntaxError: Unexpected token 'export'` when importing the vanilla browser-ESM `.js` (`public/js/health.js`). Cause: ts-jest 29.4.11 silently ignored the inline `tsconfig: { allowJs: true, module: 'commonjs' }` object in the contract's transform tuple, falling back to the backend's tsconfig (`allowJs:false`). Removing `preset: 'ts-jest'` and clearing the cache did not fix it. Real fix: a dedicated tsconfig **on disk** (`packages/backend/tsconfig.jest-web.json`, `allowJs`+`isolatedModules`+DOM lib) referenced by path in the transform. After the fix: 320/320 tests, 34 suites, 2 jest projects, coverage thresholds intact.
- Generalizes (with a different technical cause) the pattern already seen in SPEC 0009 (jest + native GL): introducing new testing infrastructure is a config spike the first time, not a free extension of the deterministic core.

### Estimation accuracy
- Estimated: S / ~30-45 min nominal, ~8-12 min actual. Deterministic core within range (Architect ~2min, Tests ~20s, Dev ~80s). The orchestrator's total real time was inflated by the ts-jest/jsdom debugging loop on the critical path — not absorbed by the nominal "S" range.

### Changes made to the workflow
- ✅ `docs/LESSONS.md` §11 (new): exact symptom ("Unexpected token 'export'" in the imported `.js`), exact fix (dedicated tsconfig on disk, not inline), and generalization of the "config spike" to jest-projects/ts-jest.
- ✅ `CLAUDE.md` §4.1: one-line pointer to LESSONS §11 (no new extensive rule — 1st occurrence of the case, evidence recorded in LESSONS).
- ✅ `CLAUDE.md` §4.1: 10th wall-clock calibration datapoint.
- ✅ `docs/RETROSPECTIVE.md`: complete entry for Feature 0012 + row in the Statistics table.

### Verification
- Backend: 320/320 tests PASS, 34 suites, 2 jest projects (`node`/`web`), coverage thresholds intact.
- `docs/index.html` verified in a real browser: nav connected, no orphan sections, 0 Mermaid errors.
- FR1-FR5 and AC1-AC3 verified by test and marked `[x]`; AC4/AC5 remain `[ ]` pending manual user verification in a real browser.
