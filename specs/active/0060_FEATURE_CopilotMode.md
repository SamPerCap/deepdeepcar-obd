# SPEC 0060 — Co-pilot mode («Modo copiloto»)

Status: active (partial: AC8 pending manual verification in a moving car) · Estimated effort: S (half a day) · Depends on: P1-17 (driving mode by speed, `lib/driving_mode.ts`)

## Objective

The owner often rides as a passenger and wants the full app with the car moving. Driving mode (P1-17) hides or disables features above 5 km/h. Add an explicit, one-tap «Modo copiloto» that lifts every driving restriction while it is on, off by default and reset on every new connection.

## Driving restrictions today (verified 2026-12-05, `grep useDrivingMode`)

| Screen | Restriction while `driving` |
|---|---|
| `screens/ExplorerScreen.tsx` | live readings paused (`useExplorerReadings(..., !driving)`); «Reintentar en sesión extendida» hidden; search field replaced by a notice; disconnected notice hidden |
| `screens/HealthScreen.tsx` | DTC, pre-ITV and used-car checks disabled (`canStart`); health check disabled (`blocked`); trip price `TextInput` hidden; `DRIVING_BLOCKED_MESSAGE` banner |
| `screens/SettingsScreen.tsx` | «Detectar sensores de mi coche» disabled + note |
| `screens/TelemetryAdvancedScreen.tsx` | whole screen replaced by `DrivingView` (3 large values; no list, filters, pins, favourites, chart modal, unidentified codes) |

Not restricted today (unchanged): Home, Dashboard, History, exports (PDF, diagnostics, recordings), drift, trip start/stop, alerts.

## Requirements

- **RF1 Pure decision.** `lib/driving_mode.ts:isDrivingRestricted(driving, copilot)` = `driving && !copilot`. Texts: `COPILOT_WARNING` («Solo si vas de pasajero: quien conduce no debe usar el móvil.»).
- **RF2 State.** `store/copilot_store.ts:useCopilotStore` (`enabled`, `toggle`, `reset`), in memory only (not persisted): off at app start. `connectWithStages` calls `reset()` when it starts, so every connection the user starts (Conectar, Reintentar, demo/simulator) begins with the mode off. The supervisor's silent reconnection after a BLE cut does not reset it. Each change is logged (`logInfo('copilot', …)`, appears in the diagnostics bundle).
- **RF3 Hook.** `store/driving_store.ts:useDrivingRestricted()` = `isDrivingRestricted(useDrivingMode(), copilot)`. The four screens use it in place of `useDrivingMode()` for every restriction in the table. `useDrivingMode` stays (raw speed state; the toggle uses it to decide when to show itself).
- **RF4 Toggle.** `components/CopilotToggle.tsx`: one button that toggles the mode. Label «Activar modo copiloto» / «Modo copiloto activo · Desactivar», `COPILOT_WARNING` under it, `accessibilityRole="switch"` + `accessibilityState.checked`, min 48 dp. Shown:
  - always in Settings (new «Modo copiloto» section near the top);
  - in Explorer, Health and Telemetry when the car is moving (`driving`), whether the mode is on or off, so the passenger can turn it on and anyone can turn it off without stopping.
- **RF5 No other change.** Nothing unrelated to driving is weakened: connection checks (`connected`, `activeSession`), `running`/`busy` guards, mutex priorities, read-only invariant, mode 04 ban, alerts and keep-awake behave as today.

## Out of scope

- Detecting who holds the phone (passenger vs driver); confirmation dialogs (the user asked for a simple toggle).
- Persisting the mode across app starts.

## Acceptance criteria

- [x] AC1 `isDrivingRestricted` truth table (4 cases).
- [x] AC2 `copilot_store`: off by default, `toggle` flips, `reset` turns it off; `connectWithStages` resets it at start (test with a failing factory).
- [x] AC3 Explorer: driving + mode off → notice, no search, no retry; driving + mode on → search field, retry button (with protected items) and live readings enabled; toggle visible only while driving.
- [x] AC4 Health: driving + mode on → DTC/check/used-car buttons enabled, price input visible, no blocked banner; mode off unchanged.
- [x] AC5 Settings: toggle always visible; driving + mode on → discover enabled, no driving note.
- [x] AC6 Telemetry: driving + mode off → `DrivingView` with the toggle; driving + mode on → full list with the toggle on top.
- [x] AC7 `scripts/check.ps1` green (type-check, lint, tests, coverage threshold).
- [ ] AC8 Real car as passenger: toggle reachable while moving, all screens usable, mode off again after reconnecting — **manual user verification**.

## Scope reconciliation

Deterministic (headless, tests): RF1-RF5, AC1-AC7. Requires a moving car (deferred to the user): AC8.

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 9 · Scope 9 → **9.0/10 PASS**

## Closing notes (2026-12-05)

Implemented headless; `scripts/check.ps1` green (1986 tests). Every restriction goes through `useDrivingRestricted`; the toggle lives in Settings and appears on Sensores, Diagnóstico and En vivo while the car moves. Use as a passenger in a moving car (AC8) is a manual user step.
