# SPEC: Device Management API & Persistence

## Objective
Complete the device management REST API: retrieve a device by id, update it (name + favorite), delete it, and reconnect by id — on top of the base created in SPEC 0002.

## Problem/Context
SPEC 0002 left `POST /api/devices`, `GET /api/devices` (list ordered by `lastConnected` DESC) and `POST /api/devices/reconnect` (by address) working and tested, with `DeviceService` on top of `IDeviceRepository` (default implementation `InMemoryDeviceRepository`). What is missing is the CRUD surface by `:id` so the client can see a device's detail, rename it/mark it as favorite, delete it, and reconnect by id.

## Reconciliation with the current domain (added during validation, 2026-07-04)
**Already implemented in SPEC 0002 — DO NOT reimplement:**
- FR1 `POST /api/devices` → `DeviceService.createDevice` (AC1 201, AC2 409 duplicate) ✅
- FR2 `GET /api/devices` → `DeviceService.getDevices` ordered by `lastConnected` DESC (AC3) ✅
- `POST /api/devices/reconnect` (by address in body) + `DeviceService.reconnect` ✅ — KEPT for backward compatibility (its 0002 tests stay green).

**Real delta of 0005 (the only thing to build):**
- FR3 `GET /api/devices/:id` — requires `IDeviceRepository.findById` (does not exist).
- FR4 `PUT /api/devices/:id` — name (uses the existing `Device.rename()`) + **`isFavorite`** (new concept).
- FR5 `DELETE /api/devices/:id` — requires `IDeviceRepository.delete` (does not exist).
- FR6 `POST /api/devices/:id/reconnect` — by-id variant (in addition to the existing by-address one).

**Scope decisions confirmed with the user (2026-07-04):**
1. **Repository**: `InMemoryDeviceRepository` is kept as the default binding (tests without Postgres). The delta = extend `IDeviceRepository` + its in-memory impl with `findById`/`delete`. The real TypeORM adapter is DEFERRED to its own future SPEC.
2. **Favorite**: `isFavorite: boolean` (default `false`) is added to the `Device` entity, to the `DeviceDTO` (`shared` package) and to the `PUT`. Since the default is in-memory, **there is no DB migration** in this SPEC; it is documented that the column arrives when the TypeORM repo lands.
3. **Reconnect**: the by-`:id` route is added and the existing by-address one is kept.

## Functional Requirements
- [x] FR1: POST /api/devices (already in 0002)
- [x] FR2: GET /api/devices ordered by lastConnected DESC (already in 0002)
- [x] FR3: GET /api/devices/:id → specific device (404 if it does not exist)
- [x] FR4: PUT /api/devices/:id → update name and/or isFavorite
- [x] FR5: DELETE /api/devices/:id → delete device (204)
- [x] FR6: POST /api/devices/:id/reconnect → update lastConnected (by id)

## Non-Functional Requirements
- Consistency: same patterns as 0002 (router factory with injectable service, typed errors with `statusCode` mapped by the existing middleware, DTO in responses — never the domain entity).
- Testability: no dependency on Postgres (in-memory repo).
- Backward compatibility: the `POST /api/devices/reconnect` route (address) and its 0002 tests stay intact.

## Acceptance Criteria
- [x] AC1: `GET /api/devices/:id` with an existing id → 200 + `DeviceDTO`
- [x] AC2: `GET /api/devices/:id` with a non-existent id → 404 `{error}`
- [x] AC3: `PUT /api/devices/:id` with `{name}` → 200, name updated
- [x] AC4: `PUT /api/devices/:id` with `{isFavorite:true}` → 200, favorite updated
- [x] AC5: `PUT /api/devices/:id` with an invalid payload (empty name) → 400
- [x] AC6: `DELETE /api/devices/:id` existing → 204 with no body; second GET → 404
- [x] AC7: `DELETE /api/devices/:id` non-existent → 404
- [x] AC8: `POST /api/devices/:id/reconnect` → 200, `lastConnected` advances and `status='connected'`
- [x] AC9: the 0002 tests (POST/GET/reconnect-by-address) stay green with no changes

## Architectural Constraints
- SOLID: `DeviceService` receives `IDeviceRepository` (DIP); adding favorite does not change the repo signature except for the 2 new methods (findById/delete).
- Clean Arch: `isFavorite` is domain state → it lives in the `Device` entity (core); the DTO (shared) exposes it; the route (api) only translates HTTP.
- Errors: reuse `DeviceNotFoundError` (404) and `InvalidDevicePayloadError` (400) from `core/exceptions/device_errors.ts`. Verify that they carry `statusCode`; if not, add it (precedent: `parse_error.ts` in 0003).
- Do not break 0002: existing routes and tests intact.

## Domain Entities & Value Objects
- `Device` (MODIFY): add `_isFavorite: boolean` (default false in `create`), getter `isFavorite`, method `setFavorite(value: boolean)` (or include it in an `update`). `rename()` already exists.
- `DeviceDTO` (MODIFY in `packages/shared`): add `isFavorite: boolean`.

## Services Involved
- `DeviceService` (MODIFY): add `getDevice(id)`, `updateDevice(id, {name?, isFavorite?})`, `deleteDevice(id)`, `reconnectById(id)`. `toDTO` includes `isFavorite`.
- `IDeviceRepository` (MODIFY): add `findById(id): Promise<Device|null>` and `delete(id): Promise<void>`.
- `InMemoryDeviceRepository` (MODIFY): implement `findById`/`delete` (also index by id, keeping the lastConnected ordering in findAll).

## Data Flow
```
GET  /api/devices/:id           → DeviceService.getDevice(id)      → repo.findById → 200 DTO | 404
PUT  /api/devices/:id {name?,isFavorite?} → DeviceService.updateDevice → repo.findById+save → 200 DTO | 400 | 404
DELETE /api/devices/:id         → DeviceService.deleteDevice(id)   → repo.findById+delete → 204 | 404
POST /api/devices/:id/reconnect → DeviceService.reconnectById(id)  → repo.findById + markConnected + save → 200 DTO | 404
```

## Affected Files
- `packages/shared/src/dto.ts` (or wherever `DeviceDTO` lives) — add `isFavorite`
- `packages/backend/src/core/entities/device.ts` — add favorite state
- `packages/backend/src/core/interfaces/device_repository.ts` — add findById/delete
- `packages/backend/src/core/exceptions/device_errors.ts` — verify/add statusCode (404/409/400)
- `packages/backend/src/infrastructure/repositories/in_memory_device_repository.ts` — impl findById/delete
- `packages/backend/src/application/services/device_service.ts` — add getDevice/updateDevice/deleteDevice/reconnectById
- `packages/backend/src/api/routes/devices.ts` — add GET/:id, PUT/:id, DELETE/:id, POST/:id/reconnect

## Required Tests
- Unit `DeviceService`: getDevice (ok/404), updateDevice (name, isFavorite, invalid payload→400, non-existent id→404), deleteDevice (ok/404), reconnectById (ok, advances lastConnected/404).
- Unit `InMemoryDeviceRepository`: findById (hit/miss), delete (removes, findAll no longer returns it), findAll still orders by lastConnected DESC.
- Unit `Device`: setFavorite/initial state isFavorite=false.
- Integration `devices.ts` (supertest, existing pattern): AC1-AC8 via HTTP with `DeviceService` on top of `InMemoryDeviceRepository`.
- Regression: the existing 0002 tests (`devices_endpoint.test.ts`) pass without modification (AC9).

## Estimated Effort
- [X] S (hours)
- Expected agent wall-clock: ~40-70 min (small delta, no DB, clear contracts).

## Retrospective
_(Completed by the Retrospective Agent after implementation)_

**Sequence and models**: Sync-Check (new, Step 0) → Architect (Opus 4.8) → Tests (Sonnet 5) + Dev (Opus 4.8) in parallel → orchestrator verification → Review (Sonnet 5) → Docs (Haiku 4.5) → Retrospective (Sonnet 5). Orchestrator: Fable 5 (main loop only). Agent wall-clock ≈ Architect ~2.7min + Tests ~1.2min + Dev ~1.2min (parallel) + Review ~1.3min + Docs ~2.8min → ~9 min of active agents + minor orchestrator fixes.

### What went wrong
- **One red test due to unmitigated timing flakiness**: `in_memory_device_repository.test.ts` (DESC ordering) used a real `new Date()` in 3 calls to `markConnected()` that landed in the same millisecond, making the order non-deterministic. The Architect's design (§5) had explicitly anticipated this risk and prescribed fake timers as the mitigation — Tests did not apply it. The orchestrator fixed it with `jest.useFakeTimers()` + `setSystemTime()`. It is the same family of lesson as "apply the already-prescribed plan B" (SPEC 0003, about DI), but applied to flakiness mitigations: when the design flags a timing risk with a solution already indicated, Tests must apply it proactively, not leave timing to chance.
- **Thin backlog SPEC, partially redundant with already-completed work**: 0005 as written scored 5.5/10 in prompt-score because FR1/FR2/FR6-partial already existed from 0002. It is a SPEC authoring problem in the backlog, not of the orchestration itself — the Step 1 reconciliation detected it before spending agents rebuilding working code.
- **Editorial asymmetry in `docs/index.html`**: 0005 was folded into the "Specifications" table without a dedicated section/nav, while 0002/0003/0004 each have their own section + side nav entry. The data is correct, but the convention remained implicit and Docs (Haiku) improvised without an explicit criterion.

### What can be improved/optimized
- Tests prompt: add an explicit instruction to apply any flakiness mitigation that the Architect's design prescribes (fake timers, fixed seeds, etc.) instead of leaving it to the agent's discretion — see the action applied below.
- Before validating a backlog SPEC with probable overlap with previous specs, a quick check would be useful (grep route/service names cited against `specs/completed/`) to anticipate the low score before invoking `/prompt-score` — not applied automatically here because it has a medium impact on the validation flow; flagged only.
- `docs/index.html` convention for delta features (that only extend a previous SPEC without adding large new surface): decide explicitly whether they deserve their own section or whether a row in the specifications table is enough — see the action applied below (the choice was: row in the table + mention in the parent section's nav, not an independent section).

### Estimation accuracy (4th datapoint)
- Estimated: S (hours) / ~40-70 min agent wall-clock — **Actual: ~9 min of active agents** (~5x below).
- With this datapoint there are now 4 accumulated datapoints: 0001 (~90-120 est. → ~100 actual, aligned), 0004 (~100-120 est. → ~28 actual, ~4x below), 0003 (~120-150 est. → ~17 actual, ~5x below), 0005 (~40-70 est. → ~9 actual, ~5x below). 3 of 4 consistently ~4-5x below the estimated range; only 0001 (the first feature, with no prior Architect design as a reference) was aligned. This is considered sufficient evidence to qualify (not impose as a rigid rule) the wall-clock estimation guidance — applied in CLAUDE.md §4.1 (see "Action on CLAUDE.md" below).

### Patterns for a reusable skill
- `flakiness-mitigation-from-design`: when the Architect anticipates a temporal non-determinism risk (timestamps that may tie) and prescribes fake timers in the design, apply it up front in the corresponding test. Same principle as `di-circular-import-extraction` from SPEC 0003, generalized to any mitigation already prescribed in the design (not just DI).
- None new from the domain this time — FR3-FR6 are standard CRUD over a pattern already established in 0002 (`validate-before-persist-service`).

### Action on CLAUDE.md / templates
- ✅ §4.1: wall-clock calibration note qualified with the 4th datapoint (see diff in CLAUDE.md).
- ✅ §4.2: added a note to the Tests pattern about applying flakiness mitigations prescribed by the design.
- ✅ §4.2 (Docs): added a note on the section/nav convention for delta features in `docs/index.html`.
- No high-impact changes proposed this time (no models, agents or business rules are touched).
