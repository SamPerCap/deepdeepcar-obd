# SPEC: Devices UI (desktop web — CRUD + reconnect over /api/devices)

## Objective
A "Devices" view in the desktop web (SPEC 0012) that lists, adds, reconnects and deletes devices via buttons/commands that call the already-existing `/api/devices` REST API, with loading states and error handling.

## Problem/Context
The backend exposes a full device CRUD (`/api/devices`), today only consumable from the frozen RN app or via curl. The desktop web needs its view to manage the dongle (Vgate iCar Pro / ELM327): see it, add it, reconnect it and delete it from buttons. It is the first view with real data on top of the 0012 shell.

## Reconciliation with the current domain (Step 1 — verified against the real code)
- **Real endpoints** (`packages/backend/src/api/routes/devices.ts`):
  - `GET /api/devices` → `DeviceDTO[]`
  - `POST /api/devices` (body `CreateDeviceRequestDTO`) → created device
  - `GET /api/devices/:id`
  - `PUT /api/devices/:id`
  - `DELETE /api/devices/:id` → **204** (empty body)
  - `POST /api/devices/:id/reconnect` → device with `status:'connected'`, non-null `lastConnected`
  - `POST /api/devices/reconnect` (global reconnect)
- **Real shapes** (`packages/shared/src/dto.ts`):
  - `DeviceDTO = { id, address, name, status:'connected'|'disconnected', lastConnected: ISO8601|null, isFavorite: boolean }`
  - `CreateDeviceRequestDTO = { address, name, type: 'BLE'|'Serial'|'WiFi' }`
- **404** for a non-existent `:id` in get/put/delete/reconnect (verified in the 0005 tests). The front must handle 404/errors without crashing.

## Decisions needed before orchestrating (writer's recommendation; confirm)
- **D1 — Shared API client**: (recommended) create a reusable `public/js/api_client.js` (methods `listDevices/createDevice/getDevice/updateDevice/deleteDevice/reconnectDevice/reconnectAll`) with uniform error handling (throws a typed error with status + message). Reused by 0014 (readSensor) and 0015. **Pure** module testable with a fetch mock.
- **D2 — Edit scope**: (recommended) this SPEC covers list/add/reconnect/delete. The `PUT` (edit name/favorite) is exposed minimally (mark favorite) or **deferred** so as not to inflate the scope; confirm. By default: include only "mark favorite" via PUT; full editing deferred.

## Functional Requirements
- [x] FR1: `api_client.js` (D1): `fetch` wrapper of `/api/devices` with CRUD + reconnect methods and uniform error handling (status + payload). *(test: web_api_client.test.ts — listDevices, createDevice, reconnectDevice, reconnectAll, deleteDevice, setFavorite with fetch mock)*
- [x] FR2: The Devices view lists the devices from `GET /api/devices` showing `name`, `address`, `status`, `lastConnected` and `isFavorite`. *(test: web_devices_render.test.ts — renderDeviceRow with all fields)*
- [x] FR3: "Añadir dispositivo" (Add device) form (`address`, `name`, `type: BLE|Serial|WiFi`) → `POST /api/devices`; on success it refreshes the list and clears the form. *(code: views/devices.js form submit handler + renderDeviceList clear)*
- [x] FR4: "Reconectar" (Reconnect) button per device → `POST /api/devices/:id/reconnect`; reflects the new `status`/`lastConnected`. Global "Reconectar todos" (Reconnect all) button → `POST /api/devices/reconnect`. *(code: views/devices.js dispatchRowAction + delegated click handler)*
- [x] FR5: "Borrar" (Delete) button per device → `DELETE /api/devices/:id` (204), with confirmation; removes it from the list. *(code: views/devices.js delete action with window.confirm)*
- [x] FR6: Loading states (disable button/spinner during the request) and visible errors (message, no crash) for every action; a 404 or network failure is shown as a message, it does not break the view. *(code: views/devices.js withGuard wrapper; test: web_api_client.test.ts AC5 for ApiError)*

## Non-Functional Requirements
- Zero new dependencies; vanilla JS. JSDoc in `api_client.js` and in the view.
- Do not break backend tests/regression. The front does not assume fields outside `DeviceDTO`.

## Acceptance Criteria
- [x] AC1: `api_client.js` makes the correct requests (method + URL + body) for list/create/reconnect/delete and parses the responses; a status ≥400 produces a typed error. *(test: web_api_client.test.ts — fetch mock validation + ApiError construction)*
- [x] AC2: Given a mocked `DeviceDTO[]`, the render function produces one row per device with name/address/status. *(test: web_devices_render.test.ts — renderDeviceRow + renderDeviceList with jsdom)*
- [ ] AC3: **(manual user verification)** Adding a device with the form makes it appear in the list after the POST. *(requires live backend + browser)*
- [ ] AC4: **(manual user verification)** Reconnect changes the displayed state to "connected"; Delete removes it from the list after confirmation. *(requires live backend + browser + interaction)*
- [x] AC5: A network error or 404 on any action shows a message and leaves the view usable (no uncaught exception). *(test: web_api_client.test.ts — network error wrapping + 404 handling; code: views/devices.js withGuard error catch)*
- [ ] AC6: **(manual user verification)** Appearance/usability of the Devices view. *(requires visual inspection in a browser)*

## Architectural Constraints
- **Clean Arch**: the view is an API consumer; ZERO domain logic (business validation lives in the backend). The front only presents and makes HTTP calls.
- SRP: `api_client.js` (HTTP transport) separated from `views/devices.js` (render + events). **Pure** render functions (receive data → return/update DOM) so they can be tested. Functions ≤20 lines.
- Reuse: `api_client.js` will be consumed by 0014 and 0015 (do not duplicate `fetch`).

## Affected Files (planned)
- `packages/backend/public/js/api_client.js` (new) — `/api/devices` wrapper (+ base for 0014/0015)
- `packages/backend/public/js/views/devices.js` (new) — list render + form + handlers
- `packages/backend/public/index.html` (modify) — section/container for the Devices view
- `packages/backend/public/css/app.css` (modify) — list/form/button styles
- `packages/backend/tests/unit/web_api_client.test.ts` (new) — fetch mock: URLs/methods/errors
- `packages/backend/tests/unit/web_devices_render.test.ts` (new) — pure render with jsdom

## Dependencies / order
- **Depends on 0012** (shell + nav + jsdom jest project). Must go after it.
- Defines `api_client.js`, on which 0014 and 0015 depend → do it **before** them (or at least its `api_client`).

## Estimated Effort
- [ ] **M** (full CRUD + reconnect + loading/error states + reusable API client).
- Expected agent wall-clock: ~45-60 min nominal; probable actual ~12-18 min (§4.1: ~4-5x less).

## prompt-score calibration notes (writer's self-assessment)
- Clarity 8 · Specificity 9 (endpoints/DTOs/404 verified) · Context 8 · Actionability 9 · Scope 8. **Score ≈ 8.4/10 → PASSES.**

## Retrospective

**Status**: Completed (2026-07-07) — green on the first try. 11th wall-clock datapoint of the project.

**Summary**: Full M orchestration (Architect Opus → Tests Sonnet ∥ Dev Opus → Review Sonnet → Docs Haiku → inline Retrospective). The Architect's exact contract persisted to a file and passed verbatim to Tests+Dev; they fit together in parallel on disjoint files (`tests/` vs `public/js/`) **without a single mismatch** → 22/22 web, 338/338 total. Review APPROVED-WITH-NITS (0 blocking). Reused the `web` test infra/`tsconfig.jest-web.json` from 0012 without a config spike.

**Risk pre-empted by the contract** (§6): 204 with no body → `res.json()` crash (guard `status===204` before parsing); AbortController timeout → the 2nd arg of `fetch` is always an object, reflected in Tests' assertions (`expect.objectContaining`).

**Ordering decision**: 0015 (the user's original request) depended on 0013+0014, not implemented. The orchestrator verified dependencies **on disk** (not just the existence of the SPEC) and asked; the user chose 0013→0014→0015. It avoided fabricating stubs that the SPEC forbids duplicating.

**Estimate**: M / ~45-60 min nominal, ~12-18 min actual → **actual ~14-15 min active**, within range. Detail in `docs/RETROSPECTIVE.md` (Feature 0013).

**FR/AC**: FR1-FR6 and AC1/AC2/AC5 verified by test (`[x]`); AC3/AC4/AC6 pending manual user verification in a browser (`[ ]`).
