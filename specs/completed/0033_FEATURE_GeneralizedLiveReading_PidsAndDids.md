# SPEC: Generalized live reading — OBD-II Mode 01 PIDs and UDS DIDs decoded by the identification catalog

## Objective
Generalize the live-reading path so that any sensor identified by the catalog (SPEC 0032) is readable over the active session — standard PIDs via raw Mode 01 and DIDs via UDS 0x22 — decoded with the catalog formula, so that `useLiveReadings` can poll any code and not just the 3 HVAC DIDs.

## Problem/Context
Actual state verified in code:
- Today the only live reading is UDS 0x22: `readSensor(did)` (`packages/mobile/src/services/sensor_reader.ts:24-32`) calls `session.handler.readDataByIdentifier(did)` and translates with `ODXTranslator` + `odx_formulas.json` (3 HVAC DIDs). A standard PID is **not readable**: there is no Mode 01 read path outside the discovery scanner.
- The transport already speaks Mode 01: `ObdPidScanner` sends `this.connector.send(Buffer.from([0x01, base]))` (`packages/mobile/src/infrastructure/obd_pid_scanner.ts:24`) over the session `connector` — and the active session (`VgateStack` from `establishSession()`, `services/connection_session.ts`) exposes both `connector` and `handler` (`discovery_runner.ts:18-19` uses both). Only the per-PID read service and its decoding are missing.
- `useLiveReadings(dids)` (`packages/mobile/src/hooks/useLiveReadings.ts:23-56`) polls `readSensor` by string every 1s with correct cleanup; its shape is reusable — what it needs is a read function that accepts a generic code reference (PID or DID), not just a DID.

## Functional Requirements
- [x] RF1: New service `readPid(pid: string): Promise<SensorReadingResponseDTO>` (or an extension of `sensor_reader.ts` decided by the Architect): over the active session (`useDeviceStore.getState().activeSession`), sends `[0x01, pid]` via `session.connector.send` (same path as `ObdPidScanner`), validates the Mode 01 response echo (`0x41`, requested PID) and extracts the data bytes. No session -> `NoActiveSessionError` (reuse the existing one, `sensor_reader.ts:7-13`). VERIFIED.
- [x] RF2: Catalog decoding: the data bytes are decoded with the formula of the standard catalog's `SensorDefinition` (SPEC 0032). The returned DTO keeps the current shape `{ did/code, value, unit, withinRange, range }` so as not to break `useLiveReadings`/`TelemetryWidgetCard` — the Architect fixes the identifier field name (backward compatibility with the current `did` field or a typed rename; if renamed, the caller grep must cover ALL consumers, rule `docs/LESSONS.md §35/§36`). VERIFIED (`did` field kept, RF2 exact DTO).
- [x] RF3: Unified entry point `readCode(ref)` where `ref` identifies `{ kind: 'PID'|'DID', code }`: dispatches to Mode 01 or UDS 0x22 according to `kind`, decodes by catalog (curated VAG DIDs keep decoding exactly as today — same formula migrated in 0032). The existing `readSensor(did)` is kept as a backward-compatible wrapper or its callers are migrated in this same cycle (Architect's decision with a caller grep in the contract). VERIFIED (readCode + readCodeByRef implemented, readSensor intact).
- [x] RF4: SUPPORTED but unidentified codes (RF4 of 0032): readable raw — the DTO returns the hex payload and length as a "raw" value with no unit, so the UI (0034) can show them; without a formula no conversion is invented. VERIFIED (optional `SensorReadingResponseDTO.rawHex?`, normative raw DTO in contract §4.1).
- [x] RF5: `useLiveReadings` generalized to poll a list of refs (mixed PIDs and DIDs) keeping its current contract: 1s default interval, `null` on failure/no session, cleanup on unmount, injectable `read` for tests. VERIFIED (hook rewritten with sequential tick + inFlight guard).

## Non-Functional Requirements
- Core 100% headless-testable with mocked `connector`/`handler` (same pattern as `elm327_over_react_native.test.ts` and the scanner tests); validation in a real car is a manual CA.
- No transport changes: zero modifications to `react_native_ble_byte_pipe.ts`/`elm327_device_connector.ts`; only their existing API is consumed.
- Polling must not mix concurrent reads on the same connector if the stack does not support it: the Architect must verify how `useLiveReadings` serializes today (it fires the tick's N reads in parallel, `useLiveReadings.ts:40-46`) against the real behaviour of `Elm327DeviceConnector` (internal queue? error on overlap?) and prescribe the mitigation (e.g. serialize the tick) BEFORE Tests/Dev run — rule "apply the prescribed mitigation up front" (`docs/LESSONS.md §4`).
- Zero new dependencies.

## Acceptance Criteria
- [x] CA1: with a mocked connector that answers `41 0C 1A F8` to `01 0C`, `readCode({kind:'PID', code:'0C'})` returns value 1726, unit rpm (formula from catalog 0032, value verified programmatically). VERIFIED.
- [x] CA2: `readCode({kind:'DID', code:'0093'})` over a mocked handler returns exactly the same as `readSensor('IDE00193')` does today (backward-compat equivalence tested). VERIFIED.
- [x] CA3: a malformed Mode 01 response (different PID echo, short length, ELM327 NO DATA) produces the typed error fixed by the contract, and `useLiveReadings` maps it to `null` (no crash, no garbage value). VERIFIED.
- [x] CA4: a ref without an active session throws `NoActiveSessionError` and the hook treats it as no-data (current behaviour preserved). VERIFIED.
- [x] CA5: the whole previous mobile suite stays green; the tests exercising `readSensor`/`useLiveReadings` listed by the contract grep are updated in this same cycle if the contract breaks them. VERIFIED (414->447 tests, 51->54 suites, no existing test broken).
- [ ] CA6 (manual, user verification, with hardware): in the real car with the Vgate, at least one standard PID (speed or RPM) shows plausible live values changing with the engine — can be validated together with RF7/CA6 of SPEC 0024 in the same car session. **PENDING: manual user verification with real hardware (does not block).**

## Architectural Constraints
- Clean Architecture: Mode 01 reading is infrastructure/application (`services/` + `infrastructure/`), decoding belongs to the catalog (0032); screens are not touched (0034).
- SOLID/DI: `readCode` receives or locates its dependencies the same way `readSensor` does today (session from the store); formulas arrive via the catalog, not hardcoded in the reader.
- Zero new dependencies.

## Affected Files (planned)
- `packages/mobile/src/services/sensor_reader.ts` (MODIFIED — `readCode`/`readPid`, backward-compat `readSensor`)
- `packages/mobile/src/hooks/useLiveReadings.ts` (MODIFIED — generic refs, RF5)
- Possible new Mode 01 response parsing module in `infrastructure/` (Architect's decision; candidate to extract what is common from `obd_pid_scanner.ts`, DRY)
- Tests for each modified/new module.

## Dependencies / order
- Depends on SPEC 0032 (catalog + formulas). The UI that takes advantage of it is SPEC 0034.
- CA6 shares a hardware session with the pending validation of SPEC 0024 (RF7/CA6).

## Estimated Effort
- [X] M — one new read path + generalization of two existing modules, all mockable; expected agent wall-clock range 30-60 min (`docs/LESSONS.md §2`). The hardware part (CA6) is a separate user session, not counted here (spike/hardware tier, same pattern as 0011/0024).

## prompt-score calibration notes (self-assessment)
- Clarity 9 · Specificity 9 (Mode 01 path cited from the real scanner line 24, connector/handler exposure verified in `discovery_runner.ts:18-19`, hook contract cited) · Context 9 (what exists and what is missing, verified, with the concurrency risk flagged as a mandatory Architect verification) · Actionability 8 (two bounded decisions are left to the Architect: DTO shape and tick serialization, both with the rule that governs them) · Scope 8 (M: no UI, no transport, hardware deferred). **Score ≈ 8.6/10 -> PASSES.**

---

## Closing (2026-07-22)

**Result**: COMPLETED (CA6 hardware pending, does not block)

**Verified figures**:
- **Mobile**: 447 total tests, 54 suites (delta +33 tests, +3 suites since SPEC 0032)
- **Coverage**: 91.56% statements
- **Backend**: 715 tests / 62 suites (verified TWICE because `packages/shared/src/dto.ts` changed with an optional `rawHex?` field)
- **TypeScript**: clean (`npx tsc --noEmit` passing)

**Review finding (cycle)**:
The discovery scanners (ObdPidScanner, UdsDidScanner) accessed the transport without going through the new mutex in `sensor_reader.ts`. Dev fixed it by injecting Proxy wrappers in `discovery_runner.ts` that route `connector.send` and `handler.readDataByIdentifier` through `enqueueTransportOp` (exported). A new test in `discovery_runner.test.ts` verifies sequential order. Review re-verified the real files and closed: **APPROVED**.

**Notes**:
- Unified decoding of PID (Mode 01) and DID (UDS 0x22) over the bundled catalog (SPEC 0032)
- Transport mutex + sequential tick prevent corruption from concurrency (contract §2, mitigation prescribed §4)
- RF1-RF5 + CA1-CA5 all verified headless. CA6 (real Vgate hardware + live speed/RPM) stays `[ ]` for a future user session with the car.
- No native changes (zero Prebuild/new APK for the headless cycle; the APK for CA6 comes from the standard pipeline without iteration).
- Backward compatibility verified: `readSensor('IDE00193')` still works byte-identical (`did` field kept, contract RF2).

## Retrospective

**Process result**: first cycle of the 0031-0033 series with a real fix round after Review (CHANGES_REQUIRED -> fix -> APPROVED). The Architect-Tests-Dev contract remained exact for what it did cover (green first time in Tests‖Dev, zero deviations); the finding was a scope gap in the contract itself, not an implementation mismatch. Full entry in `docs/RETROSPECTIVE.md` ("Feature 0033").

**What went well**:
- The Architect (Fable) confirmed from code the concurrency risk the SPEC flagged as a mandatory verification (real corruption from overlapping `send()` calls in `react_native_ble_byte_pipe.ts`) and applied the mitigation up front (mutex + sequential tick), rule `docs/LESSONS.md §4`.
- Tests‖Dev in parallel, green first time, 3rd consecutive cycle without contract deviations.
- Review found a real finding that neither the SPEC nor the contract had caught: the discovery scanners bypassed the new mutex by injecting direct `connector`/`handler`. The orchestrator returned the finding to the original Dev via `SendMessage` (retaining the ~650-line contract context) instead of applying it itself or re-briefing a new Dev — Dev resolved it with its own technical decision (Proxy wrapper to avoid breaking the identity assertions of SPEC 0028 tests). Review re-verified real files and closed APPROVED. See `docs/LESSONS.md §43` (new).
- 3rd datapoint of the "NEVER Fable" exception (Architect+Dev) — same clean result on the contract part. See `docs/LESSONS.md §40` (extended).

**What went wrong**: the contract's caller grep (§7, following `docs/LESSONS.md §35`/`§36`) correctly covered the consumers of the modified symbol/DTO, but did not inventory who else holds a direct reference to the **shared resource** (`connector`/`handler`) that the new mutex discipline was meant to protect — `discovery_runner.ts` receives it by injection, not by calling `readCode`/`readSensor`, and stayed invisible to a symbol grep. The contract declared R1 "mitigated" without having checked it. New lesson, `docs/LESSONS.md §44`.

**Workflow changes**: `docs/LESSONS.md §43` (new, when the orchestrator returns a Review finding to the original Dev via `SendMessage` instead of applying it itself), `§44` (new, the affected-files grep must cover clients of the shared resource, not just callers of the symbol) and `§40` extended (3rd Fable datapoint). `CLAUDE.md` §4.2 (Architect bullet) extended with the shared-resource clause, extending the already-live rule of §35/§36.
