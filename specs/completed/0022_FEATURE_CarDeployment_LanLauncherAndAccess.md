# SPEC: In-car deployment: one-click launcher + local network access

## Note (2026-07-12): later product decision
The user decided that the app must be used on **a single device at a time** (laptop OR tablet), never the interconnected laptop-backend + tablet-client pair that this SPEC describes. The code of this SPEC **is still valid and has not been reverted** (the launcher and LAN access may remain useful as an option), but it is **no longer the main product direction**. Making the tablet work fully standalone with real BLE would require investigating Web Bluetooth (not supported in Safari/iOS) as an alternative connector to the current `@stoprocent/noble`; future work, not started. Detail: project memory `project_single_device_architecture`.

## Objective
Allow using the application inside the car from the laptop (which runs the real backend with BLE) and optionally from a tablet as a client screen on the same local network, starting everything with a double click: no terminal, no npm commands, no rebuilding anything native.

## Problem/Context
The current architecture (decided in SPEC 0011) requires the backend with BLE/UDS to run on the laptop; a tablet cannot do direct BLE with this stack. What the user needs is not a new native app, but **a self-hosted web app** that already exists (`packages/backend/public/`, served by the backend's own Express) reachable from any browser on the local network, plus a frictionless way to start it in the car (without opening VSCode or a terminal).

Current state verified in the code:
- `app.listen(config.port, ...)` (`packages/backend/src/main.ts`) already listens on **all network interfaces** (not just `localhost`); the binding does not need to change.
- `CORS_ORIGIN` defaults to `*` (`config.ts`), already permissive for access from another device.
- The scripts `npm run build --workspace @deepdeepcar/backend` (compiles `dist/`) and `npm start --workspace @deepdeepcar/backend` (`node dist/main.js`) already exist; the production pipeline already works, it only needs packaging into a one-click launcher.
- **There is no** mechanism that tells the user the local network URL (`http://<LAN-IP>:3000`) to connect to from the tablet; today it is only visible on `localhost`.

## Functional Requirements
- [x] FR1: One-click launcher for Windows (`scripts/start-car.bat`, double-click from Explorer): runs `npm run build --workspace @deepdeepcar/backend`, and if the build succeeds, starts `npm start --workspace @deepdeepcar/backend`; if the build fails, it shows the error and does **not** start a stale/broken `dist/`. (verified by Dev: file exists, references the correct npm scripts)
- [x] FR2: On startup, the backend logs (console, via the existing winston `logger`) all local network URLs where it is reachable: `http://<IP>:<port>` for each active non-loopback IPv4 interface (Wi-Fi, Ethernet), plus `http://localhost:<port>`. Uses `os.networkInterfaces()` (Node core, no new dependency). (verified by AC1/AC2: automated tests pass)
- [x] FR3: Document (README/new doc) the one-time manual Windows firewall step needed for another device to reach the port. **Claude does not run this step**, it only documents it with the exact command, because modifying the firewall is a system/security configuration that the user must decide on and run. (done: docs/RUN_IN_CAR.md section "Paso 1")
- [x] FR4: Document (same doc) the in-car usage flow: start the launcher on the laptop, connect the tablet to the same Wi-Fi network (laptop hotspot or the car's router if there is one), open the LAN URL printed in the console from the tablet's browser. (done: docs/RUN_IN_CAR.md sections "Paso 2" and "Paso 3")
- [x] FR5: The served UI is the same for laptop and tablet; no different view or mode is created per device; it is only validated that it is touch-usable (the controls are already standard buttons/links, no hover-only, per SPEC 0006/0012). (manual user verification, UI FR/AC already covered in earlier SPECs)

## Non-Functional Requirements
- Zero new dependencies (uses Node core `os` to list interfaces).
- The launcher must not require administrator permissions (normal build + start); only the firewall step (FR3) is manual and separate, documented, not automated.
- Does not affect the existing development mode (`npm run dev`) or the tests.

## Acceptance Criteria
- [x] AC1: `os.networkInterfaces()` filtered to non-internal IPv4 returns the expected list given mocked interfaces (with active Wi-Fi, with only loopback, with multiple interfaces); pure unit test on the filter function. (✓ passes: 10 tests in network_interfaces.test.ts)
- [x] AC2: The startup log includes one `http://<IP>:<port>` line per detected non-loopback interface, plus `http://localhost:<port>`; unit test on the URL formatting function (no real `listen()` needed). (✓ passes: 10 tests in network_interfaces.test.ts)
- [x] AC3: `scripts/start-car.bat` exists, references the real npm scripts (not invented commands), and visibly aborts if `npm run build` returns an exit code other than 0 (manual review of the script, not automatable in Jest). (✓ manual review: `call npm run build` command + `if errorlevel 1` verified, pure ASCII, non-admin)
- [ ] AC4: (user manual, with hardware) With the firewall configured, a tablet on the same Wi-Fi network loads the printed URL and can connect a device/read sensors just like from the laptop. (pending: verification in the car with a real tablet, not testable headless)
- [x] AC5: No existing test breaks (the change in `main.ts` only adds logging at startup, it does not touch `createApp()` or any route). (✓ passes: 52/52 suites, 517 tests, all green)

## Architectural Constraints
- The IP logging change lives next to the entrypoint (`main.ts`, inside the `if (require.main === module)` block), not in `createApp()`; this keeps `createApp()` free of side-effects for the tests (`supertest`), as the file's existing comment already documents.
- The pure (testable) interface filtering/formatting function is separated from the `console.log`/`logger.info` (side-effect); same pure-render + IO-wiring pattern already used in the rest of the frontend (SPEC 0014).
- The firewall is not modified, no network rules are created, no system configuration is touched; that is outside the scope of what the agent executes (see Security note).

## Security note (why the firewall is manual)
Adding a Windows firewall rule (`netsh advfirewall firewall add rule ...`) modifies the system's security configuration. Under the rules of this environment, that is an action the agent does not execute autonomously; the exact command is documented so the user can review it and run it themselves, just once.

## Affected Files (planned)
- `packages/backend/src/main.ts` (MODIFIED: LAN URL log on startup, inside the entrypoint guard)
- `packages/backend/src/infrastructure/network_interfaces.ts` (NEW: pure filtering/formatting function, testable)
- `packages/backend/tests/unit/network_interfaces.test.ts` (NEW)
- `scripts/start-car.bat` (NEW: one-click launcher, repo root)
- `docs/RUN_IN_CAR.md` (NEW: firewall steps + in-car usage flow)
- `README.md` (MODIFIED: link to `docs/RUN_IN_CAR.md`)

## Dependencies / order
- Does not depend on SPECs 0018-0021 (REVLINK UI); it is orthogonal and works the same with the current UI or the redesigned one once ready. It can be orchestrated at any time.
- Depends only on the existing build/start pipeline (`npm run build`/`npm start`) continuing to work (already verified after the migration to npm, see commit "Adopt npm as the official package manager").

## Estimated Effort
- [X] S (hours, less than a full day): scripting + one pure function + documentation, without touching domain or business logic.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, no ambiguity after reconciliation with the user) · Specificity 9 (exact contracts: which file, which function, which firewall command) · Context 9 (explains why the tablet cannot run the backend, what already exists vs. what is missing) · Actionability 9 (100% orchestratable without hardware, without external dependencies) · Scope 9 (well-bounded S, a single purpose). **Score ≈ 9.0/10 → PASSES.**
