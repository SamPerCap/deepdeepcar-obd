# SPEC: Replay/Scripted DeviceConnector — Iteration Harness (no hardware)

## Objective
An alternative `IDeviceConnector` that returns **scripted** (deterministic) UDS responses, selectable via configuration, to exercise the HTTP → UDS → ODX pipeline end to end **without the dongle** and with realistic data — the test bench for iterating on the protocols quickly and robustly.

## Problem/Context
Today the default connector (`BLEConnection`) is a stub that throws → any read gives 503. To tune the protocols "many times" a deterministic path is needed that does NOT depend on the hardware or on Windows/BLE: this validates that UDS (0003) + ODX (0004) + the HTTP route work and lets us iterate on parsing/format before fighting with the real BLE (0011).

## Reconciliation with the current domain (Step 1)
- `IDeviceConnector` (core) already exists: `connect(address)`, `disconnect()`, `isConnected()`, `send(data: Buffer): Promise<Buffer>`. DIP in place.
- `di_container.ts` binds `TYPES.DeviceConnector → BLEConnection` (singleton). The comment itself says that changing it is a "one-line rebind". → adding a new connector = 1 binding + selection.
- The `UDSHandler` sends raw bytes (`[0x10,0x03]`, `[0x22, didHi, didLo]`) and expects `[0x50,0x03]`, `[0x62, didHi, didLo, ...data]`, or `[0x7F, sid, nrc]`. The replay must respond EXACTLY in that raw format (same as the `UDS_RESPONSES` test mocks).
- The DIDs and their ranges are in `odx_formulas.json` (IDE00193 bar, IDE00201 mA, IDE00202 boolean). The replay can seed plausible values within those ranges.
- The "canonical UDS responses" pattern already exists in `tests/mocks/ble_responses.ts` — reusable as a seed.

## Functional Requirements
- [x] FR1: `ReplayDeviceConnector implements IDeviceConnector`. `connect`/`disconnect`/`isConnected` trivial. `send(request)` inspects the request and returns the scripted raw UDS response.
- [x] FR2: `UDSHandler` commands: DiagnosticSessionControl (`10 03`→`50 03`, `10 01`→`50 01`) and ReadDataByIdentifier (`22 hi lo`→`62 hi lo <data>`), with NRC (`7F 22 31`) for an unseeded/negative DID.
- [x] FR3: Per-DID data from `replay_seed.ts` (map `didKey(hi,lo)→{data,negativeNrc?}`, not hardcoded in the connector). Seed: IDE00193→`[0x18]` (12 bar), IDE00201→`[0x96]` (150 mA).
- [x] FR4: Selection via env `DEVICE_CONNECTOR=replay|ble` (default `ble`), read in `config.ts`, conditional bind in `di_container`.
- [ ] FR5: (Optional, NOT implemented) jitter between reads — deferred; the value is fixed. Trivial to add in `replay_seed`/connector.

## Acceptance Criteria
- [x] AC1: With `DEVICE_CONNECTOR=replay`, `GET /api/sensors/IDE00193/readings` → 200 `{did,value:12,unit:'bar',withinRange:true,range}` (not 503). Integration test.
- [x] AC2: value consistent with the range (ODX over the scripted bytes → 12 bar in [5,16]).
- [x] AC3: unseeded/negative DID → NRC → **502** end-to-end. Integration test.
- [x] AC4: default `ble` → current behavior (503) intact; the 267 previous tests green (no regression).
- [x] AC5: openSession/read/closeSession and the full sequence work (the integration 200 implies the sequence).

## Architectural Constraints
- Clean/SRP: the connector only simulates transport; it does NOT know ODX or HTTP. The data map is injected config. DIP intact (bound to `IDeviceConnector`).
- No `any`, functions ≤20 lines, `@/` imports, JSDoc. Reuse `UDS_SERVICE`/`UDS_POSITIVE_RESPONSE` from 0003 to build the responses (no magic numbers).
- Do not break the 267 backend tests nor the default binding.

## Affected Files (planned)
- `packages/backend/src/infrastructure/replay_device_connector.ts` (new)
- `packages/backend/src/infrastructure/replay_seed.ts` (new) — map DID→dataBytes (+ optional negative marker)
- `packages/backend/src/config.ts` (modify) — read `DEVICE_CONNECTOR`
- `packages/backend/src/di_container.ts` (modify) — conditional connector bind
- `packages/backend/tests/unit/replay_device_connector.test.ts` (new)
- `packages/backend/tests/integration/sensors_replay.test.ts` (new) — GET readings with replay → 200

## Required Tests
- Unit: `send([0x10,0x03])`→`[0x50,0x03]`; `send([0x22,0x00,0x93])`→`[0x62,0x00,0x93,<data>]`; negative DID→`[0x7F,0x22,0x31]`; unknown DID→decide (NRC or error).
- Integration: with replay bound, GET /api/sensors/IDE00193/readings → 200 with in-range value; negative DID → 502; regression: by default it is still 503.

## Estimated Effort
- [X] S — Agent wall-clock: ~30-60 min nominal (~3-4x less actual).

## Retrospective — SPEC 0010

_(Implemented INLINE by the orchestrator: the Architect agent died due to the account session limit (2nd time this day); the SPEC already had exact contracts and the feature is S, so implementing it inline was more efficient than relaunching 3 agents that kept failing — consistent with the user's concern about consumption.)_

### What went well
- **Recovery from an agent cutoff (lesson 0004 applied)**: before relaunching, it was verified on disk that the Architect had not written anything; it was implemented inline instead of retrying blindly.
- The clean architecture paid off: changing the transport was a **1-branch conditional bind** (`config.deviceConnector`), without touching `UDSHandler`/services/routes (DIP). The harness gives the deterministic HTTP→UDS→ODX pipeline without hardware → the user can now iterate on protocols.
- Zero contract friction (I defined them in the SPEC): `send` responds exactly what `UDSHandler` expects (including the DID bytes echo that `assertEcho` validates). 276/276 backend + clean typecheck on the first try.

### What went wrong / notes
- **Recurring session limit**: the agents (Architect of 0009 and 0010) died midway. Pattern: for well-specified S features, implementing inline is more robust than orchestrating under limit pressure.
- `@unmanaged()` was needed again (Inversify 6) on the connector's param with a default — already documented in QUICK_REFERENCE since 0003.
- Docs: 0010 is tooling/harness (not a user flow) → by convention it does NOT get its own section in index.html; light consolidation (specs + metadata + QUICK_REFERENCE), not the full 9 tasks.

### Estimation accuracy
- Estimated: S / ~30-60 min agents — Actual: ~inline implementation in one pass (no Arch/Tests/Dev agents). The "cost" was the orchestrator's, not subagents'.

### Action on CLAUDE.md / templates
- Reinforced (implicit): for S SPECs with already exact contracts, consider direct inline implementation when the environment is hitting session limits — saves 3 spawns.
- Next: SPEC 0011 (real BLE Vgate/ELM327), spike-first with the dongle.
