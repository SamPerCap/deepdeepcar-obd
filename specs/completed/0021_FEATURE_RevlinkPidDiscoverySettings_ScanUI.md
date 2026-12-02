# SPEC: Settings screen: real PID/DID discovery (endpoint + UI)

## Objective
Add the `#ajustes` section (new hash route) that triggers and shows live a real PID/DID discovery against the ECU, fully replacing the fake simulation (`Math.random()`, `setTimeout`) of the REVLINK design's `ajustes.html` with the `CodeDiscoveryService` already implemented in SPEC 0017, exposed over HTTP for the first time.

## Problem/Context
The design exports `ajustes.html` with a PID scanner that is 100% simulated on the client (it generates random bytes and talks to no backend). This project already has the real scanning logic built and tested (SPEC 0017: `ObdPidScanner`, `UdsDidScanner`, `CodeDiscoveryService.discover()`), already bound in `di_container.ts`, but **with no HTTP endpoint exposing it yet**. This SPEC closes that gap: it exposes the service through the API and wires the real UI to it, instead of porting the design's simulation.

## Scope reconciliation
- `CodeDiscoveryService.discover()` is a potentially long operation (configurable DID range, with minimum pacing between requests, SPEC 0017 BR1/BR6) that emits progress via a callback (`onProgress`). Over HTTP this is modeled as **asynchronous start + status polling** (reusing the existing `polling.js` pattern, SPEC 0014), NOT as Server-Sent Events/WebSocket: this keeps architectural consistency with the rest of the app and avoids introducing a new transport mechanism for a single screen.
- Only **one scan can run at a time** (in-memory state of the backend process, no additional persistence); starting a second one while one is running returns 409.
- This SPEC can be validated headless with the `ReplayDeviceConnector` (SPEC 0010) like the rest of the project; it does not depend on having the physical Vgate dongle connected. The real-hardware validation of `CodeDiscoveryService` (RF-HW1 of SPEC 0017) remains deferred to a session with the car, unrelated to this SPEC.

## Functional Requirements

### Backend
- [x] FR1: `POST /api/discovery/start` starts a `CodeDiscoveryService.discover()` for the default vehicle/ECU, in the background (it does not block the HTTP response); returns `202 { runId }`. If a scan is already running, returns `409 { error: 'discovery already running' }`.
- [x] FR2: `GET /api/discovery/status` returns the current snapshot: `{ running: boolean, scanned: number, total: number, found: number, report: DiscoveryReport | null }`. Progress is updated through the `onProgress` callback already supported by `CodeDiscoveryService` (SPEC 0017 FR9), accumulated in a state variable of the route module (not in the database).
- [x] FR3: Error handling: if `discover()` rejects (e.g. connector failure), the next `GET /api/discovery/status` reflects `running: false` and an `error` field with the message; it must not leave the state stuck on `running: true` forever.

### Frontend
- [x] FR4: Register `ajustes` in the router's `SECTIONS` and its link in the topnav (already prepared as a placeholder in SPEC 0018).
- [x] FR5: The "Iniciar descubrimiento" (Start discovery) button calls `POST /api/discovery/start`; while `running`, it polls `GET /api/discovery/status` (reusing `createPoller()` from `polling.js`) and updates the progress bar + line log + results table live.
- [x] FR6: Request log: instead of simulating fake TX/RX frames, it shows the real progress available (`scanned`/`total`/`found`). The design showed each individual TX/RX frame, but the backend does not expose that level of detail over HTTP; this reduction in fidelity (aggregated log, not frame by frame) is documented as an explicit decision of this SPEC, not as an accidental omission.
- [x] FR7: Table of discovered PIDs/DIDs, populated from `report.codes` (`DiscoveredCode[]`) once the scan finishes: code, name (if the DID is one of the 3 mapped in `sensor_catalog.js`, it shows its real name; otherwise "Específico del fabricante" (Manufacturer-specific)/`—`, same as the design), status (`SUPPORTED`/`LOCKED`/etc.).
- [x] FR8: The "Copiar listado (JSON)" (Copy list (JSON)) button copies the real `report.codes` to the clipboard (same `navigator.clipboard` mechanism as the design).

## Non-Functional Requirements
- The start endpoint does not block the Express event loop while the scan runs (it uses the pacing already implemented by `UdsDidScanner`, which is already asynchronous with `await delay(...)`).
- Reuses the existing `createPoller()`; it does not create a second polling mechanism.
- Strict JSDoc, no `any`, functions ≤20 lines.

## Acceptance Criteria
- [x] AC1: `POST /api/discovery/start` with the `ReplayDeviceConnector`/mocks from SPEC 0010 returns `202` and, after waiting the configured pacing, `GET /api/discovery/status` reflects `running: false` and a `report` with codes; integration test (discovery_endpoint.test.ts).
- [x] AC2: `POST /api/discovery/start` while a scan is already running returns `409` without interrupting the active scan; integration test (discovery_endpoint.test.ts).
- [x] AC3: If `discover()` rejects (connector mocked to fail), a subsequent `GET /api/discovery/status` reflects `running: false` and `error` with the message, and does not remain stuck; integration test (discovery_endpoint.test.ts).
- [x] AC4: The `#ajustes` view renders the results table from a sample `report` (jsdom test on the pure render function, web_settings_render.test.ts).
- [x] AC5: The UI polling stops automatically when `running` becomes `false` (it does not keep requesting status indefinitely); unit test on the `createPoller` wiring (web_settings_lifecycle.test.ts).
- [x] AC6: "Copiar listado" invokes `navigator.clipboard.writeText` with the JSON of the real `report.codes` (test with `navigator.clipboard` mocked, web_settings_render.test.ts).

## Architectural Constraints
- Backend: the new HTTP route lives in `api/routes/` (new `discovery.ts` or an extension of an existing router) and injects `CodeDiscoveryService`; it does NOT instantiate `ObdPidScanner`/`UdsDidScanner` directly (DIP, same pattern as the other routes).
- The in-memory state of the running scan lives in the route module (closure), not in `CodeDiscoveryService` (which stays pure with respect to HTTP, reusable outside Express).
- Frontend: zero domain logic; only API consumption via `api_client.js` (new functions `startDiscovery()`/`getDiscoveryStatus()`).

## Affected Files (planned)
### Backend
- `packages/backend/src/api/routes/discovery.ts` (NEW)
- `packages/backend/src/main.ts` or `app.ts` (MODIFIED: registers the new router)
- `packages/backend/tests/integration/discovery_endpoint.test.ts` (NEW)

### Frontend
- `packages/backend/public/js/api_client.js` (MODIFIED: `startDiscovery()`, `getDiscoveryStatus()`)
- `packages/backend/public/js/app.js` (MODIFIED: new `ajustes` section)
- `packages/backend/public/index.html` (MODIFIED: `<section id="ajustes">`)
- `packages/backend/public/js/views/settings.js` (NEW)
- `packages/backend/tests/unit/web_settings_render.test.ts` (NEW)
- `packages/backend/tests/unit/web_api_client.test.ts` (MODIFIED: new functions)

## Dependencies / order
- Depends on: SPEC 0017 (`CodeDiscoveryService`, already complete and bound in DI), SPEC 0010 (`ReplayDeviceConnector` to validate headless), SPEC 0018 (tokens/topnav/prepared link), SPEC 0014 (`polling.js`).
- Does not depend on SPEC 0011 with real hardware; it is validated entirely headless.

## Estimated Effort
- [X] M, at the upper limit (backend + frontend). Expected agent wall-clock: ~100-140 min nominal (~20-28 min real per historical calibration).

## prompt-score calibration notes (self-assessment)
- Clarity 8 · Specificity 9 (exact endpoint contracts, response format, HTTP codes) · Context 9 (explains why polling instead of SSE, why log fidelity is reduced) · Actionability 8 · Scope 7 (touches backend + frontend, at the limit of "M"; if smaller is preferred, it could be split into "0021a backend endpoint" + "0021b UI", but it stays together because the endpoint has no value without the UI that consumes it). **Score ≈ 8.2/10 → PASSES.**
