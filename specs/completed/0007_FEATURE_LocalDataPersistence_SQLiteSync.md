# SPEC: Local Data Persistence (SQLite) — offline persistence of readings

## Objective
Save the sensor reading history in local SQLite (mobile) for offline analysis: the Dashboard persists every reading, the history chart can be read from disk (survives closing the app), and a cleanup deletes records older than 7 days.

## Problem/Context
The Dashboard (SPEC 0006) shows real-time data with an in-memory buffer of 100 points that is lost when the app is closed. The user wants a persistent history to diagnose ("the pressure dropped 30 min ago"), even without internet.

## Reconciliation with the current domain (added during validation, 2026-07-04)
**Verified actual state:**
- Mobile's `package.json` had `sqlite3` (a **Node.js** module, it does NOT work in React Native/on a device). It is replaced with **`expo-sqlite`** (native to Expo SDK 49, works in Expo Go). `react-native-sqlite-storage` (which the SPEC asked for) is discarded (requires native linking, breaks Expo Go). TypeORM is discarded (heavy in RN).
- `storage.ts` and `db/` do not exist in mobile — everything is new.
- The backend only has `GET /api/sensors/:id/readings` (read from the device). There is **NO endpoint to receive/store readings** → the sync (FR3/FR4) has no destination.
- The Dashboard (0006) has `DashboardScreen` with `refresh()` that does `setHistory(pushReading(...))` (in-memory buffer) — this is where persistence hooks in.

**Scope decisions confirmed (2026-07-04, orchestrator recommendation aligned with the user's priority: robustness + simplicity + savings):**
1. **Library: `expo-sqlite`** (already installed by the orchestrator). Thin wrapper + pure functions; no TypeORM. `sqlite3` is removed from package.json.
2. **Backend sync DEFERRED**: FR3 (sync) and FR4 (synced/unsynced) are deferred to a future SPEC because they require a backend ingestion endpoint that does not exist. 0007 = local persistence + offline read + cleanup. NO scope creep.
3. **Retention: 7 days by timestamp** (cleanup deletes records with `timestamp` > 7 days old, run at app startup). The "4320 records @ 500ms" from the original SPEC is ignored as incoherent.
4. **Priority**: robustness + simplicity + documentation; light tests (smoke + pure functions). The testable logic (row mapping, retention policy) goes in pure `lib/` functions, isolated from the native `expo-sqlite` module (which is mocked in tests) — same pattern as 0006.

## Functional Requirements (redirected)
- [x] FR1: Persist every sensor reading in SQLite (`did`, `value`, `unit`, `timestamp`).
- [x] FR2: Read the recent history from SQLite (for the offline chart), ordered by timestamp.
- [x] FR3: Cleanup: delete records older than 7 days, run at app startup.
- [ ] FR4 (DEFERRED): synchronization with the backend (synced/unsynced) — future SPEC (requires a backend ingestion endpoint; it does not exist yet).

## Acceptance Criteria
- [x] AC1: `DashboardScreen` persists every received reading in SQLite (via the storage service).
- [x] AC2: The history can be read from SQLite after restarting the app (offline works) — the chart is fed from the persisted history.
- [x] AC3: The cleanup deletes records >7 days old and keeps the recent ones (verifiable pure retention function + integration with the table).
- [x] AC4: The app does not crash if SQLite fails (storage errors are caught; the dashboard keeps working in memory).
- [ ] AC5: (runtime, manual) no perceptible impact on UI performance — manual user verification in Expo (not automatable).

## Architectural Constraints
- SRP/Clean: `services/storage.ts` (`expo-sqlite` wrapper, opens/creates the DB, executes SQL), `db/schema.ts` (table DDL + version), `lib/reading_retention.ts` (pure functions: retention filter, row↔DTO mapping). The Dashboard calls storage; presentation components know nothing about SQLite.
- Robustness: every storage operation in try/catch → never crashes the UI (AC4); if the DB fails, the dashboard degrades to memory-only.
- Types: reuse `SensorReadingResponseDTO` (shared) for the value; a persisted row adds `timestamp` (and an autoincrement `id`). Define `PersistedReading` if needed.
- No `any`; functions ≤20 lines; `@/` imports; JSDoc on every piece (documentation = user priority).

## Data schema (proposed)
Table `sensor_readings`: `id INTEGER PRIMARY KEY AUTOINCREMENT`, `did TEXT`, `value REAL`, `unit TEXT`, `timestamp INTEGER` (epoch ms). Index on `timestamp` for the cleanup and the ordered read.

## Affected Files
- `packages/mobile/package.json` — `sqlite3` → `expo-sqlite` (already done by the orchestrator)
- `packages/mobile/src/db/schema.ts` (new) — DDL + schema version
- `packages/mobile/src/services/storage.ts` (new) — expo-sqlite wrapper: init, insertReading, getRecentReadings, deleteOlderThan
- `packages/mobile/src/lib/reading_retention.ts` (new) — pure functions: `isExpired(ts, now, days)`, `rowToReading` / `readingToRow`
- `packages/mobile/src/screens/DashboardScreen.tsx` (modify) — in `refresh()` persist the reading; on mount, load history from SQLite and run cleanup
- (optional) `packages/mobile/src/hooks/useSensorHistory.ts` — if it makes sense to encapsulate load+persistence (the Architect decides; prefer simplicity)

## Required Tests (light — user priority)
- `lib/reading_retention.ts`: pure functions (isExpired inside/outside the window; row↔DTO mapping) — no mocks.
- `services/storage.ts`: smoke with `expo-sqlite` mocked (init creates the table; insert→getRecent returns what was inserted; deleteOlderThan filters). Mock of the native module.
- `DashboardScreen`: smoke — persists on receiving a reading (spy on storage.insertReading), does not crash if storage throws (AC4).
- Regression: the existing mobile tests (59) stay green.

## Environment constraint
- Install deps with `corepack yarn install` from PowerShell (`yarn` is not in PATH; see QUICK_REFERENCE).

## Estimated Effort
- [X] S (with sync deferred)
- Expected agent wall-clock: ~40-70 min nominal; probable actual ~10-20 min of active agent time (note §4.1: ~3-5x less).

## Retrospective — SPEC 0007

_(Last feature of the backlog: it completes Phase 1, 7/7 SPECs. Retrospective executed inline by the orchestrator to conserve session budget, same as Review; same scope.)_

### What went wrong
- **1 red test** (`storage.test.ts`): the `jest.mock('expo-sqlite', ...)` factory from the design referenced module variables (`execCalls`/`failNext`/`nextResult`) — jest hoists `jest.mock` to the top and **forbids referencing out-of-scope variables except those prefixed with `mock`**. Fix: rename to `mockExecCalls`/`mockFailNext`/`mockNextResult`. A failure of the mock prescribed by the Architect, not of the production code. Lesson → QUICK_REFERENCE.
- **prompt-score 4.5/10**: the backlog SPEC assumed `react-native-sqlite-storage`+TypeORM and had `sqlite3` (a Node module, useless in RN) installed; FR3 "sync" without a destination endpoint; FR2 with incoherent math. Step 1 caught it; it was redirected (expo-sqlite, sync deferred, 7d retention). The user did not answer the scope question → proceeded with the recommendations (documented), consistent with their pattern of delegating judgment + priority on robustness/savings.

### What went well
- **Exact contracts + prescribed mock**: despite the 1 red (mechanical), Dev had zero deviations and the design included the expo-sqlite mock and the 4-line wiring into the Dashboard without breaking 0006.
- **Solid robustness (AC4)**: all SQLite IO in `execAsync` that propagates; `useSensorHistory` degrades to `[]` if the DB fails; fire-and-forget `persist` that never throws → the UI never crashes. Inline Review verified it.
- **Coverage gate respected**: the Architect detected the 80% `coverageThreshold` and prescribed testing `storage.ts` with a mock (not just the pure ones) → the suite passed the gate.
- **Consumption savings**: Review and Retrospective were done inline (not as Sonnet agents), at the user's request (concern about the 5h limit).

### Estimation accuracy (6th datapoint)
- Estimated: S / ~40-70 min (or ~10-20 actual) — Actual: ~19 min of active agents (Architect ~8.5, Dev ~6.2, Docs ~3.3). Consistent with the pattern (nominal estimate ~3-4x above active agent time).

### Patterns for a reusable skill
- `local-sqlite-persistence` (in SKILLS.md): `execAsync` (Promise over the expo-sqlite callback API) + pure retention/mapping functions isolated from the native module (testable without mocks) + resilient hook that degrades to memory.

### Action on CLAUDE.md / templates
- §4.1: 6th wall-clock datapoint.
- QUICK_REFERENCE: `jest.mock()` hoisting rule (only `mock*` variables in the factory) + note that `coverageThreshold` forces covering native-module wrappers with a mock.
- Milestone: empty backlog (7/7). Next work = new SPECs (e.g. the deferred backend sync of FR4) or the pending `.git init` (see CLAUDE.md header).
