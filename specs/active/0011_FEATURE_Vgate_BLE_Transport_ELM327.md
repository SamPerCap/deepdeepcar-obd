# SPEC: Vgate iCar Pro BLE Transport (ELM327 over BLE, Node backend)

## Objective
Implement the real BLE transport in the backend (Node, on the laptop) that connects to the Vgate iCar Pro dongle and lets the `UDSHandler` (0003) read real data from the vehicle, replacing the `BLEConnection` stub.

## Problem/Context
This is the big gap for actually reading the car. Architecture decision (2026-07-06, confirmed with the user): **BLE + UDS live in the laptop's backend**; the phone is an optional consumer of the API. The dongle pairs over BLE with the laptop; the backend talks to it.

## ⚠️ Unknowns to validate VERY early (spike before accepting the SPEC as good)
This feature has high uncertainty; treat it as an iterative spike with the dongle:
1. **BLE library on Node/Windows**: candidate `@abandonware/noble` (BLE GATT central). Windows is its weakest platform (WinRT bindings). Validate FIRST that Node on this Windows can scan and connect to the Vgate; if not, evaluate alternatives (dedicated USB BLE dongle, another lib, or run the backend on Linux/RPi). Do NOT write the rest until basic connection is confirmed.
   - **Resolved (2026-07-10)**: `@abandonware/noble` fails to install on this laptop — its native binding (`bluetooth-hci-socket`) requires compiling with `node-gyp`, and there are no Visual Studio Build Tools ("Desktop development with C++") installed. **Replaced by `@stoprocent/noble`** (active fork, precompiled N-API binaries, explicit WinRT support) — installs without compiling anything. Smoke test confirmed on this laptop: `noble.state` reports `poweredOn` and `startScanningAsync()` detects real BLE devices in the environment (headphones, etc.). The specific Vgate itself has **not** been tested yet (dongle not connected/powered during this session) — pending a session with the dongle plugged into the car. See script `packages/backend/scripts/probe_vgate.ts` (`npm run probe:ble`) for that validation.
2. **Vgate GATT profile**: discover by scanning the real service + characteristics (typical ELM327-BLE: service 0xFFF0/0xFFE0, write char + notify char; confirm UUIDs with the device).
3. **Protocol: the Vgate speaks ELM327, NOT raw UDS.** The `UDSHandler` emits raw UDS bytes (`10 03`, `22 xx xx`); the ELM327 expects text commands (`ATZ`, `ATE0`, `ATSP6`/`ATSP0`, `ATSH <header>`, then the payload in ASCII hex) and responds with ASCII-hex terminated by `>`. → an **ELM327 translation layer** is needed between the UDSHandler and the BLE pipe.

## Reconciliation with the current domain (Step 1)
- `IDeviceConnector.send(Buffer): Promise<Buffer>` assumes a "raw byte pipe" — but the Vgate is not one. Design decision (to be resolved by the Architect): **do NOT put the ELM327 logic inside the raw BLE connector**. Better to split into two pieces behind `IDeviceConnector`:
  - `BleBytePipe`: pure BLE transport (write/notify of bytes) on top of noble.
  - `Elm327DeviceConnector implements IDeviceConnector`: translates raw UDS bytes ↔ ELM327 commands/responses, using the `BleBytePipe`. This is what gets bound to `TYPES.DeviceConnector`.
  This way the `UDSHandler` does not change (it keeps seeing `IDeviceConnector` with raw bytes) and the ELM327 complexity stays encapsulated (SRP/DIP). CONFIRM this design in the Architect phase.
- It builds on the SPEC 0010 harness: develop/validate the ELM327↔UDS mapping against known responses before trusting everything to the hardware.

## Functional Requirements (draft — refine after the spike)
- [x] RF1: `BleBytePipe` (noble): scan by MAC address, connect, subscribe to notify, `writeAsync`, expose a wire-level `send(bytes): Promise<bytes>` (accumulates notifies until terminator). Implemented in `NobleBleBytePipe` on `@stoprocent/noble` (2026-07-10). Scanning/connection to a real BLE device already validated (headphones, etc.); **connection to the specific Vgate pending a session with the physical dongle**.
- [x] RF2: `Elm327DeviceConnector`: ELM327 init (ATZ/ATE0/ATL0/ATSP...), set header (ATSH) for UDS, send hex payload, parse ASCII-hex response → raw Buffer that the UDSHandler understands.
- [x] RF3: Real `connect(address)`/`disconnect()`/`isConnected()`; timeouts and retries consistent with those of the UDSHandler.
- [x] RF4: Selection via `DEVICE_CONNECTOR=ble` (reuses the 0010 mechanism) → binds `Elm327DeviceConnector` + `NobleBleBytePipe` in `di_container.ts` (2026-07-10); replaces the `BLEConnection` stub (removed).
- [x] RF5: Robustness: a connection failure/timeout does not crash the process; clear logs to debug the protocol (the user will iterate a lot).

## Acceptance Criteria (hardware validation, manual)
- [ ] CA1: (manual, with dongle) the backend connects to the Vgate and reads IDE00193 → plausible value. **Pending — requires the physical dongle plugged into the car.** Tool ready: `npm run probe:ble -- <MAC>` (inside `packages/backend`).
- [ ] CA2: (manual) stable consecutive reads; reconnection after disconnection. **Pending — same hardware session as CA1.**

> **Hardware session note 2026-07-30**: the user validated the transport **in the Android app (release APK)**, whose path is `react-native-ble-plx` (SPEC 0024, closed that day). This SPEC 0011 is the **backend** transport (`noble` + `npm run probe:ble`), a different path that was **not** exercised. Given the Android-only pivot, the backend is frozen; these CA1/CA2 might never be validated by that route. Disposition pending from the user: close as "superseded by 0024 (mobile)" or leave open. It is not closed without an explicit decision.
- [x] CA3: ELM327 init + translation covered by unit tests with a mocked `BleBytePipe` (sample ASCII-hex responses → expected Buffer).
- [x] CA4: by default (`DEVICE_CONNECTOR` != ble or without hardware) nothing breaks; the replay harness (0010) remains available.
- [x] CA5 (new, 2026-07-10): `NobleBleBytePipe` covered by unit tests with `@stoprocent/noble` mocked (scan by address, scan timeout, service/characteristics discovery, notify accumulation until the terminator, write timeout, idempotent close) — see `tests/unit/noble_ble_byte_pipe.test.ts`.

## Session note (2026-07-10) — findings outside the original scope of this SPEC
When trying to validate CA1/CA2 end-to-end via HTTP, a **pre-existing architectural gap unrelated to this SPEC** was confirmed: no current HTTP route (`POST /api/devices`, `GET /api/sensors/:id/readings`) calls `IDeviceConnector.connect(address)` — `DeviceService` (SPEC 0005) is pure bookkeeping, deliberately decoupled from the physical transport (see the docstring of the `Device` entity). Therefore `GET /api/sensors/...` will keep returning 503 even if the real BLE transport works, until a future SPEC decides how/when to trigger `connect()` (e.g. when adding a device, or an explicit "activate transport" endpoint). `DeviceService` was not touched so as not to break its already-tested contract (SPEC 0005) with an undiscussed design decision. Meanwhile, `scripts/probe_vgate.ts` validates the real transport outside the HTTP API.

**Update (closed later in the same SPEC, commit `a293c4e` "Implement real Vgate BLE transport"):** the gap above **is now closed**. `POST /api/devices/:id/connect-transport` (`devices.ts`) was added, which resolves the DI container's singleton `IDeviceConnector` at request time and really calls `connector.connect(device.address.value)` (`DeviceService.connectTransport`, with tests in `device_service_connect_transport.test.ts` and `devices_connect_transport_endpoint.test.ts`). The `#devices` UI already has a per-row button ("Conectar transporte real", `devices.js`) bound to `api.connectDeviceTransport(id)`. Since `ObdPidScanner`/`UdsDidScanner`/`UDSHandler` (used by `GET /api/sensors/:id/readings` and `POST /api/discovery/start`, SPEC 0021) resolve the **same** connector singleton, once connected through that route, both sensor reads and discovery really work against real hardware — without needing `probe_vgate.ts` for anything beyond the isolated CA1/CA2 check. I leave this note instead of rewriting the paragraph above because it documents the real evolution of the finding, not just the final state.

## Architectural Constraints
- Encapsulate ELM327 and BLE in infrastructure; `UDSHandler`/services/HTTP untouched. DIP: bind to `IDeviceConnector`. No `any` except at the noble boundary (documented). Wire logs for debugging.

## Affected Files
- `packages/backend/src/infrastructure/ble/elm327_device_connector.ts` ✅
- `packages/backend/src/infrastructure/ble/elm327_codec.ts` ✅ — UDS bytes ↔ ELM327 text/hex translation
- `packages/backend/src/infrastructure/ble/noble_ble_byte_pipe.ts` ✅ (2026-07-10) — concrete impl. of `BleBytePipe` on `@stoprocent/noble`
- `packages/backend/src/config.ts` + `di_container.ts` (bind ble) ✅ (2026-07-10) — replaces the `BLEConnection` stub (removed, along with its test)
- `packages/backend/package.json` (+`@stoprocent/noble`, not `@abandonware/noble` — see Unknown 1)
- `packages/backend/scripts/probe_vgate.ts` ✅ (2026-07-10) — manual validation outside the HTTP API (see "Session note")
- unit tests of the ELM327 codec + connector with mocked pipe ✅; unit tests of `NobleBleBytePipe` with mocked noble ✅

## Dependencies / order
- **Do AFTER 0010** (iteration harness) — it allows developing the ELM327 codec against deterministic data.
- Start with a **connection spike** (unknown 1) before committing the rest.

## Estimated Effort
- [ ] M / possibly L — high uncertainty (hardware + Windows BLE + ELM327). Wall-clock cannot be reliably estimated until the spike.

## Scope reconciliation (orchestration 2026-07-06)
User decision when invoking `/orchestrate-feature`: this SPEC mixes a **hardware spike** (noble on Windows, GATT profile, real connection to the dongle; manual CA1/CA2) with a **testable deterministic core**. **ONLY the deterministic core** is orchestrated, respecting the spec's own rule ("do NOT write the rest until basic connection is confirmed"):

**In scope for this orchestration (headless, Jest, no hardware):**
- `BleBytePipe` — transport **interface** for pure BLE (write/notify of bytes, wire-level `send(bytes): Promise<bytes>` accumulating until the `>` terminator). Only the abstraction; the concrete noble impl. is deferred.
- `elm327_codec` — pure translation of raw UDS bytes ↔ ELM327 commands/responses (ASCII-hex). Covers RF2 (logic part) and CA3.
- `Elm327DeviceConnector implements IDeviceConnector` — orchestrates ELM327 init + set header + encode/decode using a `BleBytePipe` (mocked in tests). Covers RF2, RF3 (logic), RF5 (parsing/error robustness).

**Deferred to a hardware session (NOT in this orchestration):**
- ~~concrete `ble_byte_pipe` with noble + validation of Unknown 1~~ — **done 2026-07-10** (`NobleBleBytePipe` on `@stoprocent/noble`; see Unknown 1 above). RF1 complete.
- ~~`DEVICE_CONNECTOR=ble` → `Elm327DeviceConnector` binding~~ — **done 2026-07-10**. RF4 complete.
- CA1, CA2 (manual validation with dongle) — **still pending**: they require the physical Vgate plugged into the car, not available during the 2026-07-10 session.

## Retrospective

**Scope of this retrospective**: covers ONLY the orchestration of the **deterministic core** (ELM327 codec + `Elm327DeviceConnector` + `BleBytePipe` interface, see "Scope reconciliation" above). The retrospective of the hardware spike (concrete `ble_byte_pipe` with noble, RF1/RF4, CA1/CA2) will be written when that session with the real dongle takes place — this entry does NOT anticipate or replace it.

### What went wrong
- **SPEC number collision between projects**: when invoking `/orchestrate-feature`, the argument first arrived as "Spec 0011 Coche" in the **BetterBus** session, where 0011 is already a different, completed SPEC (Mermaid). The orchestrator detected the inconsistency (the title did not match the domain) and asked the user before proceeding, but it cost a round trip. Root cause: `/orchestrate-feature` does not force an early check that the number + project actually correspond to the SPEC's title on disk before reading it in depth.
- **Minor Review friction** (non-blocking, resolved inline by the orchestrator, no extra Dev round): 3 nits — (1) dead/unreachable branch in the codec's token mapper, (2) uncovered constructor default-parameter branch of the connector (~66% branch), (3) out-of-scope multi-frame decoding not explicitly documented. All 3 were corrected directly without re-invoking Dev.
- No contract friction between Tests and Dev (see "What went well") — nothing more to report in this category.

### What can be improved/optimized
- **Process — cross-project SPEC number sanity check**: `/orchestrate-feature <Project> <NNNN>` should, as a first step (even before Step 0's Sync-Check), confirm that `specs/{backlog,active}/<NNNN>_*` exists inside the indicated `<Project>` and that its title is consistent with what the user is asking for, instead of assuming that the number alone is enough context. This project (Coche) and BetterBus number SPECs independently, so number collisions between projects are structurally possible and will happen again. Applied below in CLAUDE.md.
- **Reusable precedent — "spike/hardware SPEC → orchestrate only the deterministic core"**: SPEC 0011 replicates for a *hardware* case the pattern already used for config-only/documentation SPECs in other projects (merging agents when the SPEC type does not fit the full 5). Here the adjustment was different: agents were not merged, the RF/CA **scope was reduced** to the testable portion without hardware, leaving the rest explicitly deferred and the SPEC in `active/` (not `completed/`) until the real spike takes place. It is worth recording this as an explicit precedent so that the next SPEC with a hardware dependency does not reinvent the decision from scratch. Applied below in CLAUDE.md.
- Nothing to reproach in the contracts-first pattern — it is already consolidated (see below); no further adjustment needed there.

### Estimation accuracy
- Estimated: **M / possibly L — "wall-clock cannot be reliably estimated until the spike"** (the uncertainty came from the hardware, not from the logic core).
- Actual (deterministic core, the only orchestrated scope): Architect ~180s (~3 min), Dev ~106s (~1.8 min), Tests ~91s (~1.5 min, in parallel with Dev), substantial Review (inline nits, no extra round), Docs ~236s (~4 min).
- **Deviation**: significant, in the project's already known direction (~4-5x below a typical M) — but the interesting datum is not the magnitude but the **calibration of the estimation method**: the SPEC itself already warned that estimating wall-clock BEFORE the spike was impossible, precisely because it mixed hardware uncertainty with deterministic logic in the same figure. As soon as the scope was separated (the "Scope reconciliation" step) and only the deterministic part was orchestrated, that part estimated and behaved like a normal M SPEC — consistent with the calibration pattern of 8 previous datapoints in `docs/RETROSPECTIVE.md`. **Lesson**: when a SPEC mixes external uncertainty (hardware, network, third-party services) with deterministic internal logic, "not estimable" applies to the whole but NOT to the deterministic portion once descoped — separate them in the "Estimated Effort" section instead of inheriting the "not estimable" label for everything.

### Patterns for a reusable skill
1. **`contracts-first-parallel-orchestration`** (reconfirmed, not new): Architect (Opus) produces an exact contract document (signatures, exact byte/string values, throw conditions) shared; Tests (Sonnet) and Dev (Opus) consume it in parallel on disjoint files. Result in 0011: Dev clean typecheck and Tests 35/35 green on the first try, zero red→green iterations, zero contract mismatches. It is already the 2nd+ consecutive datapoint of this pattern in the project (see SPEC 0003/0004 in `docs/RETROSPECTIVE.md`) — proven enough to treat it as default practice, not as an experiment.
2. **`elm327-uds-codec`**: pure translation of raw UDS bytes ↔ ELM327 ASCII-hex commands/responses, isolated from the real BLE transport layer via `IDeviceConnector`/`BleBytePipe`. Reusable if another ELM327-compatible dongle with a different BLE pipe is supported in the future (only the concrete implementation of `BleBytePipe` would change, not the codec).
3. **`deterministic-slice-of-hardware-spike`** (process pattern, not code): when a SPEC mixes a hardware spike with deterministic logic, explicitly descope in a "Scope reconciliation" section, orchestrate only the testable portion without hardware, and keep the SPEC in `active/` (partial) instead of `completed/` until the real spike closes the rest.

### Action on CLAUDE.md / templates
See the "Changes applied to the workflow" section added in `docs/RETROSPECTIVE.md` — `CLAUDE.md` §4.1 (new calibration datapoint) and §4.2 (cross-project sanity check + spike/hardware precedent) were edited. Both changes are considered medium impact (they document an already executed pattern, they do not alter business rules or the agent set) and were applied directly.
