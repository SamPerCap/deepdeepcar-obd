# SPEC: Real BLE transport in React Native: ELM327/UDS without an external backend

## Objective
Make the mobile app (`packages/mobile`) really connect over BLE to the Vgate iCar Pro and speak ELM327/UDS with the ECU **without depending on any Node backend on another machine**, reusing the `Elm327DeviceConnector`/`UDSHandler` already built in `packages/backend`, with a new BLE transport over `react-native-ble-plx` instead of `@stoprocent/noble`.

## Status
**COMPLETED (2026-07-30).** Deterministic core (FR1-FR6, AC1-AC5) green since 2026-07-20; FR7/AC6 (real hardware) **verified by the user in the session with Vgate + Ibiza on 2026-07-30** (the app connected and read live). Separate open concern (does not block): value accuracy vs. the car's display → 0017 RF-HW3 / observation 2026-07-30.
- FR1–FR6, AC1–AC5: ✅ **DONE** (headless, 115 mobile Jest tests green)
- FR7, AC6: ⏳ **PENDING** (requires a session with real hardware: Vgate iCar Pro + Seat Ibiza)

This SPEC remains in `specs/active/` until FR7/AC6 are closed with the physical device.

## Problem/Context
User decision (2026-07-12): the laptop's performance in the real tests was poor; the app must be able to run entirely on the tablet/smartphone (Android), without an external backend; see `specs/ANDROID_MOBILE_ROADMAP.md` (Phase 1) and the project memory `project_single_device_architecture`.

Real state verified in the code (not assumed):
- `packages/mobile/src/services/ble_scanner.ts` already uses `react-native-ble-plx` to scan/connect, but **it does not speak ELM327**: it only does `connectToDevice()` + `discoverAllServicesAndCharacteristics()`, without writing/reading characteristics with the real protocol.
- The protocol logic (`packages/backend/src/infrastructure/ble/elm327_codec.ts`, `elm327_device_connector.ts`, `elm327_errors.ts`, `uds_handler.ts`) is **pure TypeScript, with no Node imports** (`fs`/`os`/`path`), verified with grep. `Elm327DeviceConnector` depends on the `BleBytePipe` interface (`open`/`close`/`isOpen`/`writeAndRead`), not on noble directly.
- The only piece coupled to noble is `NobleBleBytePipe` (`packages/backend/src/infrastructure/ble/noble_ble_byte_pipe.ts`): it scans by MAC (not by advertised service UUID, since ELM327-BLE clones like the Vgate often omit the FFF0 service from the advertising packet), connects, discovers the service + RX/TX characteristics, subscribes to RX notify, and accumulates bytes until it sees the ELM327 terminator `>` (`ELM327_PROMPT_BYTE`, 0x3E) before resolving `writeAndRead()`. At most one write in flight at a time (ELM327 is strictly request/response).
- `react-native-ble-plx` (already installed, `node_modules/react-native-ble-plx` present) exposes an equivalent API: `manager.connectToDevice(id,{timeout})`, `device.discoverAllServicesAndCharacteristics()`, `device.monitorCharacteristicForService(service,char,listener)` (notify), `device.writeCharacteristicWithResponseForService(service,char,base64)` (write); it works with base64 strings, not `Buffer` directly, so conversion is needed.

## Functional Requirements
- [x] FR1: `ReactNativeBleBytePipe implements BleBytePipe` (exactly the same contract as `NobleBleBytePipe`: `open(address)`, idempotent `close()`, `isOpen()`, `writeAndRead(data: Buffer): Promise<Buffer>`), built on `react-native-ble-plx`. Same configuration options as `NobleBleBytePipeOptions` (RX/TX service/characteristic UUIDs, scan/write timeouts). **Verified in** `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`.
- [x] FR2: `open(address)` connects by MAC/id (not by advertised service UUID, same reason as noble: the Vgate does not always advertise FFF0), discovers services/characteristics, subscribes to RX notify via `monitorCharacteristicForService`, and exposes a single persistent listener that feeds the pending promise of `writeAndRead`. **Verified in tests** `react_native_ble_byte_pipe.test.ts` AC1.
- [x] FR3: `writeAndRead(data)` writes with `writeCharacteristicWithResponseForService` (converting `Buffer`→base64) and accumulates the notify chunks (converting base64→`Buffer`) until the accumulated buffer contains `ELM327_PROMPT_BYTE` (0x3E), the same cut criterion as `NobleBleBytePipe`. At most one write in flight; configurable timeout that rejects with a clear error if the terminator does not arrive. **Verified in tests** AC2–AC3.
- [x] FR4: `close()` cancels the notify subscription and disconnects the device; idempotent (calling it twice does not throw). **Verified in tests** AC4.
- [x] FR5: `Elm327DeviceConnector` and `UDSHandler` (reused from `packages/backend/src`, **without modifying their logic**) work on top of this new pipe without changes; the only new piece is the concrete `BleBytePipe`. **Verified in tests** `elm327_over_react_native.test.ts` (AC5).
- [x] FR6: The reused files (`elm327_codec.ts`, `elm327_errors.ts`, `elm327_device_connector.ts`, `uds_handler.ts`, and the interfaces/value-objects they depend on: `device_connector.ts`, `connection_error.ts`, `timeout_error.ts`, `sensor_reading.ts` if applicable) are copied/moved to a shared package or directly to `packages/mobile/src`. Architect decision: copied verbatim to `packages/mobile/src` with a parallel structure. **Verified by contract** `0024_contract.md` §7 (list of 19 files).
- [x] FR7: Manual verification with real hardware (Vgate + Seat Ibiza): `open()` connects, `UDSHandler.readDataByIdentifier('IDE00193')` returns a plausible value; the mobile equivalent of `probe_vgate.ts`, exposed as a minimal diagnostic button/screen or a test script runnable on the emulator/device. **VERIFIED by the user (2026-07-30): the app (release APK) really connected to the Vgate and read live data with values+unit. The standalone transport (react-native-ble-plx → ELM327 → UDS) works end-to-end.**

## Non-Functional Requirements
- No new dependencies; `react-native-ble-plx` is already installed.
- `Elm327DeviceConnector`/`UDSHandler`/`elm327_codec.ts` are reused **without modifying their internal logic** (same pattern as the project's "exact contracts"); if something does not compile in the RN environment (e.g. the global `Buffer`), it is solved with a polyfill or an explicit import, not by rewriting the protocol logic.
- The deterministic core (byte parsing/accumulation, terminator cut criterion, timeouts) must be testable with Jest + a mocked `react-native-ble-plx`, without hardware; same pattern as `noble_ble_byte_pipe.test.ts` in the backend.
- Verification with real hardware (FR7) is manual by the user; it does not block agent orchestration and is validated in a separate session with the physical device.

## Acceptance Criteria
- [x] AC1: `open(address)` with a mocked `react-native-ble-plx`: connects, discovers characteristics, subscribes to notify; if it does not find the service/characteristics, it throws `ConnectionError` with a clear message (same behavior as `NobleBleBytePipe`). **Verified test**: `react_native_ble_byte_pipe.test.ts`.
- [x] AC2: `writeAndRead(data)` with a mock that emits the notify in 2-3 fragmented chunks (simulating a small MTU): accumulates correctly and resolves only when the complete buffer contains the byte `0x3E`, never earlier. **Verified test**: same as AC1.
- [x] AC3: `writeAndRead` with a mock that never emits the terminator: rejects with `TimeoutError` after the configured timeout, without leaving the pipe in a stuck state (a later call can retry). **Verified test**: same as AC1.
- [x] AC4: `close()` called twice does not throw (idempotent); called before `open()` does not throw either. **Verified test**: same as AC1.
- [x] AC5: With the mocked pipe injected into `Elm327DeviceConnector`, the full ELM327 initialization sequence (`ATZ`/`ATE0`/`ATSP...`/`ATSH`) + a UDS read through `UDSHandler.readDataByIdentifier()` produces the same result as the equivalent existing test in the backend with a mocked `NobleBleBytePipe`; this confirms nothing was broken by reusing the logic. **Verified test**: `elm327_over_react_native.test.ts`.
- [x] AC6: (manual, with hardware) `open()` really connects to the Vgate, and a real read of `IDE00193` returns a plausible value with unit; the "see it working" criterion that the user asked for in the sprint. **VERIFIED by the user (2026-07-30): connected and read live data with unit. NOTE: the user observed that some values are displayed DIFFERENT from the car's display → doubt about the ACCURACY of the decoding/semantic mapping, not about the transport. AC6 asks for a "plausible value with unit" (transport), which is met; the exactness of the value is a separate concern (0017 RF-HW3 / observation 2026-07-30), and does not block closing this transport SPEC.**

## Architectural Constraints
- SRP/DIP: `ReactNativeBleBytePipe` implements `BleBytePipe` and nothing else knows that `react-native-ble-plx` exists outside this class; neither `Elm327DeviceConnector` nor `UDSHandler` may import the native SDK.
- `packages/backend/src` is not touched; the reused files are **copied/moved** (see FR6), not modified in their original location, so as not to risk the already-green backend suite.
- If it is decided to move code to `packages/shared/src`: only logic without Express/Inversify/Node-only dependencies; if something depends on `inversify` (like `Elm327DeviceConnector`, which uses `@injectable`/`@inject`), first verify that `inversify` works the same in the Hermes/React Native runtime before assuming it; if it causes friction, it is acceptable to instantiate `Elm327DeviceConnector`/`UDSHandler` without the DI container on mobile (manual constructor), documenting it as a decision, not as a silent patch.

## Affected Files (planned)
- `packages/mobile/src/services/ble/react_native_ble_byte_pipe.ts` (NEW)
- `packages/mobile/src/services/ble/elm327_codec.ts`, `elm327_errors.ts`, `elm327_device_connector.ts`, `uds_handler.ts` (NEW: copied/adapted from `packages/backend/src`, or relocated to `packages/shared/src` if the Architect confirms they depend on nothing backend-only)
- `packages/mobile/src/core/interfaces/ble_byte_pipe.ts`, `device_connector.ts` (NEW: interfaces copied, or shared via `packages/shared`)
- `packages/mobile/src/core/exceptions/connection_error.ts`, `timeout_error.ts` (NEW, copied)
- `packages/mobile/tests/unit/react_native_ble_byte_pipe.test.ts` (NEW)
- `packages/mobile/tests/unit/elm327_over_react_native.test.ts` (NEW: AC5, equivalent to the backend's noble+ELM327 integration test)
- `packages/mobile/package.json` (possible: no changes if no new dependency is needed)

## Dependencies / order
- Depends on: SPEC 0011 (the original ELM327/UDS connector, from which this one starts). No dependency on SPECs 0018-0023 (those are only for the web track).
- Blocks: Phase 2 of the roadmap (on-device PID/DID discovery) and Phase 3 (real sensors in `DashboardScreen`); both need this transport working first.
- See `specs/ANDROID_MOBILE_ROADMAP.md` for the remaining phases.

## Estimated Effort
- [X] M/L: greater uncertainty than a normal M feature because it is this project's first contact with `react-native-ble-plx` on real hardware (Android runtime permissions, notify behavior with small MTU). Spike/hardware tier (like SPEC 0011): first orchestrate the deterministic core (FR1-FR6, AC1-AC5) headless with the mocked pipe; FR7/AC6 (real hardware) is validated in a separate session with the device, without blocking the rest.

## prompt-score calibration notes (self-assessment)
- Clarity 8 (one-sentence objective, context of why now) · Specificity 9 (exact contract taken from the real `NobleBleBytePipe`, signatures and cut criterion verbatim) · Context 9 (verified with grep what is reusable and what is not, not assumed) · Actionability 8 (deterministic core 100% orchestratable without hardware; only FR7/AC6 requires the physical device) · Scope 8 (bounded M/L: "one new connector + reuse what exists", the rest of the roadmap stays in separate phases). **Score ≈ 8.4/10 → PASSES.**

## Retrospective

**State at the close of this phase**: deterministic core (FR1-FR6, AC1-AC5) complete and green; FR7/AC6 (real hardware) deferred to a separate session, just as this SPEC's own "spike/hardware" tier anticipated (CLAUDE.md §4.2, same pattern as SPEC 0011).

**Close (2026-07-30)**: the user tested the release APK against the real Vgate + Ibiza: it connected, reconnected and read live telemetry. FR7/AC6 closed; SPEC moved to `specs/completed/`.

### What worked well
- **Architect contract before Tests+Dev in parallel, zero deltas**: `specs/active/0024_contract.md` fixed exact signatures, the `open()`/`writeAndRead()`/`close()` sequence, an error table per failure path, and, crucially, the exact `react-native-ble-plx` mock that Tests had to build (§8 of the contract). Dev reported zero deviations from the contract after tracing the transitive import closure; independently verified by running the full mobile suite: 20/20 suites, 115/115 tests green (confirmed by the orchestrator, not just self-reported). Another data point reinforcing the already existing rule "Exact contracts = green on the first try" in CLAUDE.md §4.2; it teaches nothing new, it only confirms it under an additional hard architectural constraint (do not touch `packages/backend/src`).
- **The Architect's "copy everything to mobile, nothing to shared" decision** correctly resolved the tension between the SPEC's preference (FR6 "prefers shared") and the hard constraint of not touching `packages/backend/src`; documented as deliberate technical debt (diverging backend/mobile copies), not as a silent patch.
- **Removing Inversify decorators instead of risking DI under Hermes**: lower-risk decision explicitly justified (mobile has no DI container, the backend tests already instantiate with a direct `new`), consistent with CLAUDE.md §4.2 "err toward the lower-risk option".
- **Review found a real wiring gap, not just style**: `close()` did not clear `pendingChunk`, which could let an orphaned timeout from an abandoned `writeAndRead()` interfere with a later call if the same pipe instance is reused after a reconnection. The orchestrator applied the one-line fix (`this.pendingChunk = undefined;` in `close()`) directly, without re-invoking Dev/Review, and re-verified only the affected test file (17/17 green) before continuing.
- **Verification of `docs/index.html` in a real browser, not headless**: given this project's history (LESSONS §23, Docs falsely claiming "verified in browser"), the orchestrator opened the real file, confirmed `document.querySelectorAll('section').length === 26` and captured the new section rendering after clicking its nav link; the deterministic verification, not Docs' narrative, is what closed this point.

### What did not work / friction
- No new process friction in this phase (Tests/Dev in parallel without file conflicts, Review without iteration back to Dev, Docs with a verifiable self-report). The only real finding (`close()`'s `pendingChunk`) was an omission inherited both from the original noble reference and from the Architect's own contract (contract §5.4 did not include the cleanup); neither a Dev failure with respect to the contract, nor something Tests could have caught without that specific reconnection case in mind.

### Gap detected, out of scope for this SPEC
- The mobile suite has a global 80% coverage gate (`jest.config.js`) that was already failing BEFORE this SPEC (72.2%/73.7%/73.1%/75.3% at baseline via `git stash`) and still does not reach 80% after this SPEC (75.5%/79.6%/76.1%/≥80% functions): a net improvement but it does not close the gate. The real command run by `npm test`/CI is plain `jest`, which **does not invoke `--coverage`**, so the configured gate is not applied in practice day to day. It is not a regression of this SPEC (the coverage exclusion in contract §6.1 is correct and necessary); it is pre-existing technical debt of the project. It is recorded as evidence in `docs/LESSONS.md`, not resolved here.

### Process changes applied
- None in CLAUDE.md; see the justification in `docs/LESSONS.md §24`. Evidence and full narrative of this phase also in `docs/RETROSPECTIVE.md`.
