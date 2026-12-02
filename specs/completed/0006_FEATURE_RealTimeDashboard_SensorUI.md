# SPEC: Real-time Dashboard & Sensor UI

## Objective
Mobile UI (React Native + Expo) that shows the main sensor (HVAC pressure, IDE00193) in real time: needle gauge, value/range/status, alert if out of range, history chart, and a reconnect button, with auto-refresh every 500ms.

## Problem/Context
The user wants to "see AC pressure in real time". The backend already exposes `GET /api/sensors/:id/readings` (SPEC 0003). What is missing is the mobile presentation layer that consumes it and displays it clearly and robustly.

## Reconciliation with the current domain (added during validation, 2026-07-04)
**Verified actual state:**
- Mobile has `device_api.ts`, `useConnection.ts`, `device_store.ts` (Zustand), `DevicesScreen.tsx`, `ble_scanner.ts`. `sensor_api.ts` does NOT exist — it must be created.
- Backend `GET /api/sensors/:id/readings` (0003) returns **`{ did, value, unit, withinRange, range: [min,max] }`** (defined in `sensor_reading_service.ts`). The `SensorReadingDTO` in `packages/shared` has a DIFFERENT shape (`{ sensorId, value, unit, status, timestamp }`) and is NOT used by that endpoint. The mobile client MUST use the real HTTP shape.
- In real runtime, that endpoint returns **503** (BLE is a stub since 0003) until the BLE transport lands. The dashboard will show the error state + reconnect button (FR7). In tests axios is mocked.
- `react-native-svg` **already installed** (13.9.0, Expo SDK 49-compatible) by the orchestrator for this SPEC. `react-native-charts-wrapper` is NOT used (not compatible with Expo Go).

**Scope decisions confirmed with the user (2026-07-04):**
1. **Gauge (FR2) and history LineChart (FR6) → both with `react-native-svg`**, hand-implemented. A single native dependency, Expo-compatible. `react-native-charts-wrapper` is discarded.
2. **History buffer (FR6): circular window of 100 points** (~50s at 500ms). The "1 hour" from the original SPEC is ignored as incoherent; documented.
3. **Priority: robustness, simplicity, good documentation and easy wiring between pieces. Tests in the background** (personal-use app): light smoke-type tests (render without crashing, hook fires on interval, alert threshold, buffer cap), WITHOUT exhaustiveness and WITHOUT breaking the 42 existing mobile tests.
4. **DTO**: define the real shape of the response as a shared type (`SensorReadingResponseDTO` in `packages/shared`, shape `{ did, value, unit, withinRange, range }`) and use it in the mobile client; the Architect decides whether to also align the backend to that type (low risk, same shape) or leave it.

## Functional Requirements
- [x] FR1: `DashboardScreen` shows the main sensor (HVAC pressure IDE00193).
- [x] FR2: Rotating-needle visual gauge (react-native-svg), range 0–25 bar.
- [x] FR3: Current value, normal range and status (OK / Warning / Error).
- [x] FR4: Auto-refresh every 500ms (polling `GET /api/sensors/IDE00193/readings`) via the `useAutoRefresh` hook.
- [x] FR5: Visual alert (red banner) if pressure < 2 or > 25 bar (out of range).
- [x] FR6: History chart (svg LineChart) with a circular window of 100 points.
- [x] FR7: "Reconectar" (Reconnect) button visible when the sensor does not respond / is disconnected.

## Acceptance Criteria
- [x] AC1: `DashboardScreen` mounts without errors (render smoke test).
- [x] AC2: The gauge reflects the received value (e.g. 12.0 bar → needle at the proportional position). *(render smoke test; exact proportionality = manual verification)*
- [x] AC3: `useAutoRefresh` fires the fetch at the configured interval (verifiable with fake timers).
- [x] AC4: out-of-range value (<2 or >25) → Error state + `AlertBanner` visible.
- [x] AC5: the history accumulates points and respects the cap of 100 (the 101st discards the oldest).
- [ ] AC6: (runtime, not unit) no perceptible lag — target <16ms/frame; **pending manual verification in Expo runtime** (not measured in this orchestration).
- [x] AC7: on network error / 503 → disconnected state + Reconnect button (FR7).

## Architectural Constraints
- Clean/SRP: `sensor_api.ts` (HTTP), `useAutoRefresh` (generic reusable polling), `useSensorReadings` or logic in the screen (orchestration + buffer), pure presentation components (`Gauge`, `AlertBanner`, `LineChart`) with no fetching inside.
- State: follow the existing Zustand pattern if shared state is needed; if the dashboard is self-contained, local state with hooks is acceptable (document the decision).
- Robustness: handle 503/network down without crashing (error state + reconnect), clear the interval on unmount (no leaks), buffer with a hard cap.
- Types: no `any`; use the shared DTO for the response.
- Documentation: every component/hook with clear JSDoc; documented wiring (how screen → hook → api → components fit together).

## Status thresholds (FR3/FR5) — explicit
- **OK**: value within the backend's `range` [min,max] (or within 2–25 if there is no range).
- **Error**: value < 2 or > 25 bar (outside physical limits) → red AlertBanner.
- **Warning**: outside the backend's normal `range` but within 2–25 (near the limit). (If the Architect simplifies to only OK/Error for robustness, document it.)

## Affected Files
- `packages/shared/src/dto.ts` — +`SensorReadingResponseDTO { did, value, unit, withinRange, range: [number,number] }`
- `packages/mobile/src/services/sensor_api.ts` (new) — `getSensorReading(did): Promise<SensorReadingResponseDTO>`
- `packages/mobile/src/hooks/useAutoRefresh.ts` (new) — generic polling with interval + cleanup
- `packages/mobile/src/screens/DashboardScreen.tsx` (new) — orchestrates fetch + buffer + render
- `packages/mobile/src/components/Gauge.tsx` (new, svg)
- `packages/mobile/src/components/AlertBanner.tsx` (new)
- `packages/mobile/src/components/LineChart.tsx` (new, svg)
- (optional) `packages/mobile/src/App.tsx` — route/show DashboardScreen if it fits the existing pattern

## Required Tests (light — user priority)
- `useAutoRefresh`: fires the callback at the interval (fake timers) and cleans up on unmount.
- `DashboardScreen`: mounts without crashing with a mocked `getSensorReading` (render smoke), shows the value, and shows AlertBanner when the value is out of range.
- Buffer logic: when exceeding 100 points, discards the oldest (test of the pure buffer function).
- Regression: the 42 existing mobile tests stay green.

## Estimated Effort
- [X] M
- Expected agent wall-clock: ~60-90 min (calibration note §4.1: probably ~4-5x less in active agent time).

## Retrospective — SPEC 0006

_(First MOBILE/UI feature of the workflow. Retrospective executed inline by the orchestrator to conserve session budget after a limit cutoff; same scope as the Retrospective Agent.)_

### What went wrong
- **1 red test** (`useAutoRefresh.test.ts`): it used `advanceTimersByTime` (synchronous), which does not drain microtasks; the hook's anti-overlap guard resets `inFlight` in an async `finally`, so the 2nd tick still saw it in flight. **Not a production bug** (with real timers 500ms pass and the microtask is drained). Fix: `advanceTimersByTimeAsync`.
- **Docs (Haiku) did not mark the FR/AC** as `[x]` in the SPEC (its checklist asked for it; it interpreted it as "post-Docs"). The orchestrator marked them, honestly leaving **AC6 unmarked** (performance <16ms is Expo runtime, not measured).
- **AC6 not verifiable** in headless orchestration: mobile/UI features have runtime ACs (perf, visual appearance) that the workflow cannot close → they remain for manual user verification.

### What can be improved/optimized
- Reconciliation (prompt-score 5/10) avoided a disaster: the SPEC assumed `react-native-charts-wrapper` (incompatible with Expo Go), did not list `sensor_api.ts`, had a conflicting DTO and the "1h/100 points" incoherence. Step 1 caught it; 4 decisions confirmed with the user put it back on track.
- Environment gap: `yarn` is not in PATH (neither Bash nor PowerShell). Dependency installation via `corepack yarn install` in PowerShell. Documented in QUICK_REFERENCE.
- The orchestrator de-risked the parallel phase by installing `react-native-svg` itself and verifying 42/42 before launching Tests+Dev.

### Estimation accuracy
- Estimated: M / ~60-90 min agents — Actual: M / ~20 min of active agents (Dev ~11min, the longest for 10 files + 2 svg with JSDoc). **5th datapoint**, ~3-4x below (consistent pattern: 0001 aligned; 0003/0004/0005 ~4-5x; 0006 ~3-4x).

### Patterns for a reusable skill
- `real-time-polling-ui` (documented in SKILLS.md): `useAutoRefresh` (latest-ref + inFlight guard + cleanup) + pure functions (`classifyReading`/`pushReading`) + pure svg components decoupled from the fetch.

### Action on CLAUDE.md / templates
- §4.1: 5th wall-clock datapoint added.
- §4.2/Docs: marking FR/AC as `[x]` is an explicit responsibility of Docs (without marking unverified ACs, e.g. runtime performance).
- New note: mobile/UI features must mark their runtime ACs (perf/visual) as "manual user verification" from the SPEC onward.
- Minor debt observed (Review NIT): `API_BASE_URL` duplicated in `device_api.ts` and `sensor_api.ts` (2 copies) — rule of three, extract if a 3rd appears.
