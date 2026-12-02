# SPEC: Robust reconnection to the ELM327 — resync/drain to avoid "unparseable hex response OK"

## Objective
Make reconnecting to the ELM327 adapter after a disconnection work reliably, eliminating the `ELM327: unparseable hex response "OK >"` failure caused by leftover responses from the previous session that the first UDS data command reads out of sync.

## Problem/Context
Bug found testing the APK against real hardware (Vgate iCar Pro BLE + car, 2026-07-26): the first connection went fine; after disconnecting and trying to **reconnect**, `ELM327: unparseable hex response "OK >"` is raised.

Root cause verified in code:
- `Elm327DeviceConnector.send()` (`packages/mobile/src/infrastructure/ble/elm327_device_connector.ts:59-66`) decodes **every** response as UDS hex via `decodeElm327ToUds`. `"OK"` is not hex -> it throws `unparseable hex response "OK"`.
- On the other hand `runAtCommand()` (`elm327_device_connector.ts:68-76`) DOES tolerate status responses: it only looks for error tokens, it does not decode hex. `"OK"` is the normal response of an **AT** command (e.g. `ATSH7E0`, `ATE0` of the `initSequence`, `elm327_device_connector.ts:19,47-50`).
- Therefore a UDS data `send` received an AT response (`"OK"`): **response desynchronization**. That it only happens on reconnecting (not on the 1st connection) points to leftover ELM327 output from the previous session, buffered in the device/UART, delivered as the first notify response after reconnecting and consumed by the first `send` (typically the `10 03` of `openSession`).

Additional context: each reconnection creates a new stack (`createVgateStack` -> new `ReactNativeBleBytePipe`), so there is no carried-over JS state; the offset comes from the **physical device**. There is already a precedent for cleaning informative noise in `elm327_codec.ts` (`ELM327_NOISE` discards `SEARCHING...`), but `"OK"` is a legitimate AT response and **must not be silently swallowed in a data context** (it would hide a real desync): the correct solution is to **resynchronize**, not to mask.

## Functional Requirements
- [x] RF1: On (re)connect, the connector **drains/resyncs** the leftover ELM327 output before the first data read, so that the first UDS `send` reads its own response and not a leftover AT one. The Architect decides the mechanism (e.g.: discard pending bytes/notifies when opening the pipe; send a known command and consume until a clean state; a "flush" phase in `connect()` before marking `connected`). **Done**: new `pipe.drain(quietMs, maxMs)` method (discards chunks until silence/cap); `connect()` calls it after `pipe.open` and before init.
- [x] RF2: `disconnect()` (`elm327_device_connector.ts:54-57`) and the pipe's `close()` cycle (`react_native_ble_byte_pipe.ts`) leave the transport fully clean (notify subscription removed, `pendingChunk` cleared, flags reset) so as not to carry responses between sessions — verify the actual current state and reinforce if needed. **Done**: verified that `close()` already cleans everything (subscriptions+pendingChunk+flags); covered by the connect->disconnect->connect cycle test (CA2). No production change needed.
- [x] RF3: Data read robustness against a leftover status response: if a `send` nevertheless receives a response that is clearly an AT status (`"OK"`) and not hex data, the connector treats it as a **recoverable desynchronization** (e.g. discarding it and re-reading once), NOT as a fatal `unparseable hex`. The Architect defines the limit (one bounded retry, no loops) so as not to mask a persistent error. **Done**: `isStatusEcho("OK")` in `send()` -> `drain()` + re-issues ONCE (`if`, not `while`). Architect analysis (contract): a mere re-send would perpetuate the shift; that is why the extra frame is drained before re-issuing.
- [x] RF4: The behaviour of the 1st connection (which already works) and the parsing of valid UDS responses (including the `SEARCHING...` cleanup of the previous SPEC) are kept intact. **Done**: the 2 pre-existing integration tests stay green; `decodeElm327ToUds`/tokens/`ELM327_NOISE` untouched; default `initSequence` unchanged.

## Non-Functional Requirements
- Core testable headless with a mocked `BleBytePipe`/connector that simulates: (a) a leftover `"OK"` response as the first response after reconnecting, (b) the `connect -> disconnect -> connect` cycle. No hardware.
- Zero new dependencies. Do not break the "one writeAndRead in flight" pattern of the ELM327 (strict request/response).
- Do not change the default `initSequence` unless the chosen mechanism requires it and it is justified.

## Acceptance Criteria
- [x] CA1: with a mocked pipe that delivers `"OK\r>"` as the first response after reconnecting and then the correct UDS response, `openSession('extended')` **succeeds** (does not throw `unparseable hex response`). **Verified by test** (`elm327_over_react_native.test.ts`, reconnect desync case + `drain` before the first init).
- [x] CA2: the `connect -> disconnect -> connect` cycle over the same connector/pipe leaves the transport consistent: the 2nd connection works the same as the 1st (clean subscription and state, no carried-over responses). **Verified by test** (connect/disconnect/connect cycle: `pipe.close` called, `isConnected()` toggles, 2nd connect works).
- [x] CA3: a genuinely non-hex and persistent response (that is not a one-off leftover `"OK"`) still produces a clear error (no infinite loop or hang). **Verified by test** (persistent "OK" -> rejects `Elm327Error` after exactly 2 `writeAndRead`, no loop).
- [x] CA4: the whole mobile suite stays green; the pre-existing tests of `elm327_device_connector` / `react_native_ble_byte_pipe` / `elm327_over_react_native` that are affected are updated in the same cycle. **Verified by the orchestrator**: 60 suites / 557 tests green, `tsc --noEmit` EXIT 0.
- [x] CA5 (manual, user verification, with hardware): in the real car, disconnecting and reconnecting to the Vgate works without restarting the app or the adapter, showing the "Conexión correcta" (Connection successful) pop-up. **VERIFIED by the user (hardware session Vgate iCar Pro + Seat Ibiza, 2026-07-30): "I was able to reconnect" (user's words, translated). CA closed.**

## Architectural Constraints
- Clean Architecture: resynchronization lives in the infrastructure layer (connector/pipe), not in the domain or UI. The pure codec (`elm327_codec`) remains stateless.
- SOLID: the drain mechanism does not couple the connector to `react-native-ble-plx` (it uses the `BleBytePipe` interface). Zero new dependencies.

## Affected Files (planned)
- `packages/mobile/src/infrastructure/ble/elm327_device_connector.ts` (MODIFIED — resync/flush on connect, robustness in send)
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts` (possible: drain API / cleanup verification in close)
- `packages/mobile/src/core/interfaces/ble_byte_pipe.ts` (possible: drain method if the Architect adds it)
- Tests of the above (UPDATED/NEW)

## Dependencies / order
- Orthogonal to 0036 (discovery) and 0038 (hero); the three are independent bugfixes from the 2026-07-26 hardware session.
- Shares the hardware session (CA5) with 0024 RF7 / 0033 CA6 / 0034 CA6.

## Estimated Effort
- [X] S/M — change bounded to connector/pipe with mechanism uncertainty (light spike: reproduce the desync with a mock); expected agent wall-clock range 30-60 min (`docs/LESSONS.md §2`). The real confirmation is a manual user CA.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (exact symptom + one-sentence root cause) · Specificity 8 (file:line of `send`/`runAtCommand`/`initSequence`; the fix mechanism is left to the Architect as it is uncertain, but with clear direction and limits) · Context 9 (why only on reconnecting; `ELM327_NOISE` precedent and why "OK" must not be swallowed) · Actionability 8 (RF1/RF3 give direction with guards; reproducible headless) · Scope 8 (S/M contained to the transport layer). **Score ≈ 8.4/10 -> PASSES.**

## Retrospective

**Result**: green first time, 0 deltas. Tests (Sonnet) + Dev (Opus) in parallel on disjoint files. Suite 543->557 (+14), 60 suites, typecheck EXIT 0, coverage 92.33%. The orchestrator's independent verification (production diffs + suite + typecheck).

**Wall-clock**: Dev ~101s, Tests ~159s (parallel). Under the estimated 30-60 min range (the SPEC already warned of greater uncertainty as a "light spike").

**The key design decision — trace the mechanism, not the symptom**: the SPEC left the mechanism to the Architect ("uncertain"). The temptation was the symptom fix (RF3: "if OK arrives, re-read"). Tracing the desync frame by frame revealed that a **mere re-send perpetuates the shift** (it consumes the "OK" but leaves the real response buffered for the next command). That forced the two-front design: drain in `connect()` (kills the root) + a resync backstop that **drains before re-issuing** (it does not re-issue blindly). Reinforced lesson: in a stateful desynchronization bug, fixing at the read point perpetuates; you have to drain/reset at the source. The "spike" uncertainty was resolved with deterministic analysis, without needing hardware.

**Other notes**:
- RF2 turned out to be "verify, not implement": the pipe's `close()` already cleaned everything (subscriptions+pendingChunk+flags, reinforced by a Review finding from 0024). It was covered with the cycle test (CA2) without new code. A good example of an RF that closes by confirming existing invariants.
- Backward compat without friction: `drain` was added to the `BleBytePipe` interface and the timings to `Elm327ConnectorOptions` with defaults; the only pre-existing test adjustment was adding `drain: jest.fn()` to the connector mock (predicted by contract §0, landed without surprises).

**Live rules**: none new to CLAUDE.md. Confirms existing rules (exact contracts = green first time; grep of call-sites/mocks §35/§36; measured coverage §26; programmatic metadata verification §36). No new entry in `docs/LESSONS.md` — the reasoning "drain at the source vs. patching at the read" is captured in contract §1 and here.
