# SPEC: UDS Protocol Handler (ISO 14229) — Sensor Reading

## Objective
Implement a handler for the UDS (Unified Diagnostic Services) protocol that allows reading vehicle sensor data (HVAC pressure, temperature, current, etc.) from the connected Vgate iCar Pro device.

## Problem/Context
With BLE connected (SPEC 0002), we need to read real data from the vehicle. UDS is the ISO 14229 standard used by modern OBD II systems for diagnostic communication. Without this handler:
- We cannot send commands to the vehicle
- We cannot read sensors (AC pressure, temperature, etc.)
- Raw CAN bus data means nothing (bytes without context)

The user story asks to "see AC pressure in real time" — this requires reading IDE00193 via UDS.

## Functional Requirements

- [x] FR1: Open a UDS session (command 10 03) — `UDSHandler.openSession('extended')`
- [x] FR2: Validate the response (expected: 50 03) — `UDSResponse.parse()` + `assertPositive()`
- [x] FR3: Read a sensor by identifier (ReadDataByIdentifier, 22 xx xx) — `UDSHandler.readDataByIdentifier(did)`
- [x] FR4: Handle UDS errors (7F 22 31 = Request Out Of Range) — `UDSNegativeResponseError` with NRC mapping
- [x] FR5: Close the UDS session (10 01) — idempotent `UDSHandler.closeSession()`
- [x] FR6: Timeout on every command (max 1000ms) — `sendWithTimeout()` with Promise.race
- [x] FR7: Automatic retry on timeout (max 2 attempts) — `withRetry()` only on `TimeoutError`
- [x] FR8: Send commands via BLE (ByteArray → BLE → vehicle) — injected `IDeviceConnector`

## Non-Functional Requirements

- Latency: Individual read < 200ms (includes timeout)
- Reliability: 95%+ successful reads (without retry)
- Scalability: Support 50+ different sensors (DID list)
- Compliance: ISO 14229-1 (UDS standard)

## Acceptance Criteria

- [x] AC1: openExtendedSession() sends 10 03 and gets response 50 03 — ✅ tests/unit/uds_handler.test.ts
- [x] AC2: readDataByIdentifier('IDE00193') returns raw Buffer (e.g.: [0x18]) — ✅ tests/unit/uds_handler.test.ts
- [x] AC3: Timeout after 1000ms → throws error — ✅ tests/unit/uds_handler.test.ts (fake timers)
- [x] AC4: Error 7F 22 31 → throw UDSError("Request Out Of Range") — ✅ `UDSNegativeResponseError.message = nrcMessage(0x31)`
- [x] AC5: closeSession() sends 10 01 — ✅ tests/unit/uds_handler.test.ts (idempotent)
- [x] AC6: Multiple consecutive reads work without disconnection — ✅ tests/integration/sensors_route.test.ts
- [x] AC7: Tests cover: success, timeout, negative error, retry — ✅ 235 backend tests (61 new); all classes 80%+ coverage

## Architectural Constraints

- **SOLID**: IProtocolHandler interface (Core) + UDSHandler implementation (Infrastructure)
- **Clean Arch**: Services inject IProtocolHandler, they do not create UDSHandler() directly
- **Error handling**: Custom exceptions (UDSError, TimeoutError) in Core
- **No hardcoding**: DIDs (sensor IDs) come from configuration or DB, not constants in code

## Domain Entities & Value Objects

### Value Objects (Core)
- `DiagnosticIdentifier` (DID)
  - value (string: 'IDE00193', 'IDE00201', etc.)
  - validates hex format

- `UDSResponse` (response parser)
  - serviceId (number: 0x50 for a successful read)
  - dataBytes (Buffer: pure data)
  - isNegative (boolean: if service ID = 0x7F)
  - errorCode (number: if negative)

### Exceptions (Core)
- `UDSError` extends Error
  - serviceId
  - errorCode
  - message ("Request Out Of Range", etc.)

- `TimeoutError` extends Error

## Services Involved

### Backend
- `UDSHandler` (infrastructure) → handles the protocol
  - openSession(sessionType): Promise<void>
  - readDataByIdentifier(did): Promise<Buffer>
  - closeSession(): Promise<void>
- `SensorReadingService` (application) → orchestrates UDS + parsing
  - readSensor(did): Promise<SensorReading>

### Interfaces (Core)
- `IProtocolHandler`
  - openSession(sessionType: 'extended' | 'standard'): Promise<void>
  - readDataByIdentifier(did: string): Promise<Buffer>
  - closeSession(): Promise<void>

## Business Rules

- BR1: Extended session (10 03) required for access to live data
- BR2: A command cannot be sent without an open session
- BR3: If a command times out, close the session and reconnect
- BR4: DIDs valid only on MQB A0 (Seat Ibiza 6F) — document
- BR5: A 7F response → specific error according to the error code (22 31, etc.)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Backend (Express)                               │
│ ┌───────────────────────────────────────────┐   │
│ │ GET /api/sensors/:id/readings             │   │
│ │ → SensorReadingService.readSensor('IDE00193')│
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.openSession('extended')        │   │
│ │ ├─ send([0x10, 0x03])                    │   │
│ │ ├─ wait for response 50 03 (timeout 1s)  │   │
│ │ └─ Retry x2 on timeout                    │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.readDataByIdentifier('IDE00193')│   │
│ │ ├─ send([0x22, 0x00, 0x93])              │   │
│ │ ├─ wait for [0x62, 0x00, 0x93, <data>]   │   │
│ │ └─ timeout 1s                             │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Buffer: [0x18]                     │
│ ┌───────────────────────────────────────────┐   │
│ │ UDSHandler.closeSession()                 │   │
│ │ ├─ send([0x10, 0x01])                    │   │
│ │ └─ wait for response 50 01                │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Raw bytes                          │
│ ┌───────────────────────────────────────────┐   │
│ │ ODXTranslator (SPEC 0004)                 │   │
│ │ ├─ translate('IDE00193', [0x18])         │   │
│ │ └─ → 12.0 bar                            │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Human-readable value               │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP Response:                            │   │
│ │ { value: 12.0, unit: 'bar', did: '...' }│   │
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
                    ↓ UDS over BLE
              Vgate iCar Pro
                    ↓ CAN Bus
              Seat Ibiza (ECU)
```

## Affected Files (Plan vs. Actual Delivery)

### Core — Created/Modified
- ✅ `packages/backend/src/core/interfaces/did_codec.ts` (NEW — not planned in the SPEC)
- ✅ `packages/backend/src/core/constants/uds_nrc.ts` (NEW — cleanly separates core/infra)
- ✅ `packages/backend/src/core/value_objects/uds_response.ts` (NEW)
- ✅ `packages/backend/src/core/exceptions/uds_error.ts` (NEW — base + UDSNegativeResponseError + UnexpectedResponseError + SessionNotOpenError + UnknownDidError)
- ✅ `packages/backend/src/core/exceptions/timeout_error.ts` (NEW)
- ✅ `packages/backend/src/core/exceptions/protocol_error.ts` (MODIFIED — adds `statusCode = 502`)
- ✅ `packages/backend/src/core/exceptions/connection_error.ts` (MODIFIED — adds `statusCode = 503`)

### Infrastructure
- ✅ `packages/backend/src/infrastructure/uds_constants.ts` (NEW — UDS_SERVICE, UDS_SESSION_SUBFUNCTION, UDS_POSITIVE_RESPONSE)
- ✅ `packages/backend/src/infrastructure/did_codec.ts` (NEW — MapDidCodec + defaultDidMap)
- ✅ `packages/backend/src/infrastructure/uds_handler.ts` (NEW — was "update" in the SPEC but the class did not exist)
- ✅ `packages/backend/src/infrastructure/ble_connection.ts` (MODIFIED — JSDoc clarification, no functional change)

### Application
- ✅ `packages/backend/src/application/services/sensor_reading_service.ts` (NEW)

### API
- ✅ `packages/backend/src/api/routes/sensors.ts` (NEW — GET /api/sensors/:id/readings)

### DI & Entrypoint
- ✅ `packages/backend/src/di_container.ts` (MODIFIED — +2 TYPES, +3 bindings)
- ✅ `packages/backend/src/main.ts` (MODIFIED — register sensors router)
- ✅ `packages/backend/src/di_types.ts` (NEW — not planned in the SPEC; it removed the circular import risk, avoided via the current pattern)

## Required Tests

### Unit Tests
- [ ] DiagnosticIdentifier validation → rejects an invalid ID
- [ ] UDSHandler.openSession() → sends 10 03, validates response 50 03
- [ ] UDSHandler.readDataByIdentifier() → sends 22 xx xx, returns buffer
- [ ] UDSHandler with timeout → retry x2, then error
- [ ] UDSResponse parsing → identifies error 7F 22 31
- [ ] TimeoutError → custom exception with a clear message
- [ ] closeSession() → sends 10 01

### Integration Tests
- [ ] Mock BLE: send a full UDS exchange (open → read → close)
- [ ] Multiple reads → reuses the session without reopening
- [ ] Timeout on open → does not attempt read

### Mock BLE Responses
```typescript
// tests/mocks/ble_responses.ts
export const UDS_RESPONSES = {
  OPEN_SESSION: Buffer.from([0x50, 0x03]),
  IDE00193_RESPONSE: Buffer.from([0x62, 0x00, 0x93, 0x18]),  // pressure
  IDE00201_RESPONSE: Buffer.from([0x62, 0x00, 0x01, 0x32]),  // current
  CLOSE_SESSION: Buffer.from([0x50, 0x01]),
  ERROR_OUT_OF_RANGE: Buffer.from([0x7F, 0x22, 0x31]),
}
```

## Estimated Effort
- [X] M (1-2 days)
- [ ] L (3-5 days)

**Expected agent wall-clock**: ~120-150 minutes

---

## Technical Notes

### UDS Command Structure

```typescript
// Example: Open Extended Session
// Command: 10 03
// [0x10] = Service ID (DiagnosticSessionControl)
// [0x03] = Extended Session subfunction

// Expected response: 50 03
// [0x50] = Service ID + 0x40 (0x10 + 0x40 = positive response)
// [0x03] = Echo of subfunction

// Sensor read: 22 xx xx
// [0x22] = ReadDataByIdentifier
// [0xF1, 0x90] = DID IDE00193 (hex)
// Response: 62 F1 90 <data>
```

### Error Codes (UDS Negative Response 7F)

```
7F 22 31 = Request Out Of Range
7F 22 33 = Security Access Denied
7F 12 01 = Sub-function not supported
7F 31 01 = Request correctly received, but timing incorrect
```

### Retry Logic

```typescript
async function readWithRetry(did: string, maxRetries = 2): Promise<Buffer> {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await uds.readDataByIdentifier(did)
    } catch (error) {
      if (error instanceof TimeoutError && i < maxRetries - 1) {
        // Retry
        await sleep(100)
        continue
      }
      throw error
    }
  }
}
```

## Design Decisions

- **1000ms timeout**: Standard for automotive diagnostics
- **Retry x2**: Recovers from false network timeouts without excess latency
- **closeSession on error**: Avoids inconsistent state (open session + error)
- **Custom exceptions**: Allows specific handling in the Application layer
- **DID in config, not code**: Future: read from DB or ODX file

## Reconciliation with the actual delivery

### Documented deviations from the original SPEC

**1. File `uds_handler.ts` — Classification: WAS "update", BECAME "new"**
- SPEC said: `packages/backend/src/infrastructure/uds_handler.ts` (update: implement full protocol)
- Reality: the class did not exist, it was created from scratch (NEW)
- Impact: none functionally; the D1..D16 design contracts are met exactly

**2. File `di_types.ts` — CREATED DURING IMPLEMENTATION without being planned**
- The SPEC did not mention it; it emerged as a defensive pattern to avoid the circular import risk between `di_container.ts` and `uds_handler.ts`/`sensor_reading_service.ts`
- Impact: minimal; pattern already used in the project (e.g. ODXTranslator). It was evaluated and decided to keep it in `di_container.ts` directly with `TYPES` as a module object (Inversify + Jest tolerate it). If Dev opted for `di_types.ts`, it is valid.

**3. Modified exceptions — `protocol_error.ts` and `connection_error.ts`**
- The SPEC did not mention them as files to modify; it did mention "custom exceptions (UDSError, TimeoutError) in Core" as NEW
- Reality: `ProtocolError` and `ConnectionError` already existed; `statusCode` properties were added so the generic HTTP middleware maps codes automatically (D10)
- Impact: backward-compatible; it only adds properties

**4. UDS constants split into 2 files — `core/constants/uds_nrc.ts` + `infrastructure/uds_constants.ts`**
- The SPEC mentioned a single file `infrastructure/uds_constants.ts`
- Reality: `nrcMessage`/`UDS_NRC_MESSAGES` was moved to `core/constants/uds_nrc.ts` so that `uds_error.ts` (core) does not depend on infrastructure (it violated Clean Arch)
- Impact: architectural improvement; `UDS_SERVICE`/`UDS_POSITIVE_RESPONSE` stay in infra (correct)

**5. DID → bytes mapping convention — RESOLVED IN DESIGN**
- The SPEC contained 3 incompatible sources: Data Flow `[0x22,0x00,0x93]`, Technical Notes `[0xF1,0x90]`, Mocks `[0x62,0x00,0x93,0x18]`
- Resolution (D2): `[0x00,0x93]` won (consistent with Data Flow + Mocks, which are the test oracle)
- Implementation: injectable `MapDidCodec` with a configuration map (D2/D3) — not arithmetically derivable
- Impact: none; the SPEC already documented the conflict; the `[0xF1,0x90]` note was explicitly discarded

**6. BLE stub in production — EXPECTED BEHAVIOR**
- The SPEC assumes: "DI resolves TYPES.DeviceConnector → BLEConnection"
- Reality: BLE is still a stub; `GET /api/sensors/:id/readings` → `ConnectionError` → HTTP 503
- Impact: documented and expected; when real BLE lands, `UDSHandler` does not change (it depends on the injected `IDeviceConnector`)

### Effort/timeline deviations
- Estimated: M (1-2 days), ~120-150 min of agent wall-clock
- Delivery: 235/235 backend tests green (61 new), 42/42 mobile tests green, 277 total
- Wall-clock: measured by the orchestrator (not available in this consolidation)
- Conclusion: Delivery completed; all ACs are verified

---

## Retrospective

_(Completed by the Retrospective Agent after implementation)_

### What went wrong
- **The suite did not go green on the first try after the parallel Tests+Dev run**: 3 iterations (174 pass + 7 broken suites → 218/230 → 235/235). Unlike SPEC 0004, the cause was NOT a contract mismatch between Tests and Dev — both agreed on signatures, error messages, retry semantics (`maxAttempts=2`) and `subarray(3)` without friction. The real cause was DI infrastructure (Inversify):
  1. Circular import `di_container.ts` ↔ `uds_handler.ts` — a risk that the Architect's own design (D15) had already anticipated with an explicit plan B ("try as is first; if it fails, extract TYPES to `di_types.ts`"). It materialized as expected and cost 1 full iteration before applying the already-prescribed plan B.
  2. Inversify 6 requires a decorator on **every** constructor argument of an `@injectable` class: the undecorated 3rd parameter `options` broke the planner at resolution time. `@optional()` was not enough — `@unmanaged()` was needed. This cost 2 additional trial-and-error iterations.
- **Design gap detected by Tests (positive sign of adversariality)**: D10 required `InvalidDiagnosticIdentifierError` to map to HTTP 400, but `parse_error.ts` was not on the list of files to modify in the Architect's design. The orchestrator fixed it (statusCode=400) before running the full suite, preventing Review from finding it later.
- **Docs (Haiku) delivered 6 of 8 tasks, with the remaining 2 reported ambiguously or omitted**: one was left as "verify later" without being closed, and the `SKILLS.md` update was not even mentioned in its final report. The orchestrator detected it by direct verification (grep) against the disk, not because Docs flagged it. Resending the assignment to Docs died from the account session limit on resume (0 tokens) — the orchestrator completed the 2 tasks inline (skill `uds-protocol-handler` in SKILLS.md + 2 snippets in QUICK_REFERENCE.md) instead of relaunching a third attempt, applying the lesson from SPEC 0004 of "verify disk before relaunching".
- **The account session limit hit again** (2nd consecutive feature after 0004), this time on the Docs resume. No real loss: the 2 pending tasks were small and were completed inline without having to rebuild agent context.
- **Docs pattern inverted relative to SPEC 0004**: in 0004, Docs overreached its scope (it wrote the retrospective entry outside its role). In 0003, Docs under-delivered (2 of 8 tasks not closed, one unmentioned). Two consecutive features with Docs failing in opposite directions of the same problem: calibrate the exact scope of its tasks and verify it completed them.

### What can be improved/optimized
- **Apply plan B of an already-identified design risk when its upfront cost is trivial**: D15 already foresaw the circular import `di_container`↔`uds_handler` and already prescribed the solution (extract `di_types.ts`), but the process instructed "try as is first". When plan B costs one new trivial file (not a restructuring), trying first the path that the design itself flagged as likely to fail only adds an iteration without providing new information — the design already had enough certainty. Applied as a note in CLAUDE.md (see below).
- **Verifiable checklist for Docs, not just a task list**: Docs (Haiku) received 8 tasks and delivered 6 complete + 2 in an ambiguous state. A prompt with a numbered checklist that demands self-verification per item ("do not report an item as complete without grep/file-read evidence of the resulting file") would have detected the gap before the orchestrator had to do it on its own. Alternative to evaluate if the pattern repeats in the next feature: split the Docs assignment into 2 smaller batches instead of 8 tasks at once.
- **Pre-orchestration reconciliation kept paying dividends**: detecting `uds_handler.ts` as non-existent (despite being marked "update"), BLE still a stub, and the contradiction among 3 DID→bytes mapping sources (Data Flow `[0x22,0x00,0x93]` vs Technical Notes `[0xF1,0x90]` vs Mocks) BEFORE orchestrating prevented any of those 3 gaps from being discovered mid-design or implementation (in contrast to BetterBus SPEC 0016, where an equivalent gap was only detected in the Architect's design phase). The Architect resolved the contradiction in D2 (Data Flow/mocks win) with an injectable `DidCodec` instead of arithmetic encoding — a clean decision already verified by tests.

### Estimation accuracy
- Estimated: M (1-2 person-days) / ~120-150 min agent wall-clock.
- Actual: **~17 min of summed active agent wall-clock** (Architect ~4.8 + Tests ~2.4 + Dev ~3.3 in parallel with Tests + Review ~1.2 + Docs ~5.0, plus a failed Docs resume of ~5.7 min with 0 useful tokens due to the session limit), plus ~10-15 min of orchestrator verification/fixes (3 suite iterations + DI fixes + Docs tasks completed inline).
- Deviation: **significant, ~5x below the estimate** — the third consecutive datapoint well below the estimated range (0001: ~100 min actual vs ~90-120 estimated, aligned; 0004: ~28 min vs 100-120 estimated, ~4x below; 0003: ~17 min vs 120-150 estimated, ~5x below). Unlike 0004 (zero red→green iterations), in 0003 there WERE 3 suite iterations — and even so the active agent wall-clock stayed far below the estimate, which suggests that DI/Inversify friction resolves quickly in wall-clock terms (the fixes were small and localized) even if it costs iterations. With 3 datapoints (1 aligned, 2 far below), evidence begins to accumulate that the template's wall-clock range is systematically inflated for M-size features with a detailed Architect design — but the 0004 recommendation to wait for 4-5 datapoints before recalibrating the default "Estimated Effort" section is kept. The calibration note in CLAUDE.md §4.1 is updated with this third datapoint.

### Patterns for a reusable skill
1. `uds-protocol-handler`: complete openSession→readDataByIdentifier→closeSession pattern with timeout+retry over an injected `IDeviceConnector` — documented in `docs/SKILLS.md` (Docs task completed inline by the orchestrator).
2. `di-circular-import-extraction`: a process pattern (not just a code one) — when the design anticipates a circular import risk in DI with an already-defined plan B of trivial cost (new file like `di_types.ts`), apply plan B up front instead of trying the known-risky path first. Candidate to be named explicitly in the workflow (applied below).
3. `unmanaged-constructor-args-inversify`: when an `@injectable()` class has constructor parameters that are not injected dependencies (e.g. configuration `options`), decorate them with `@unmanaged()` instead of `@optional()` — Inversify 6 requires a decorator on every argument, and `@optional()` does not cover the case of "this argument is never injected". Reusable for any infrastructure class with configuration options injected via constructor.

### Action on CLAUDE.md / templates
- ✅ **Applied** — §4.1: third wall-clock calibration datapoint (0003: ~17 min actual vs ~120-150 estimated, ~5x below), evaluating whether recalibration is now due (the recommendation to wait for 4-5 datapoints is kept, but the trend is documented).
- ✅ **Applied** — §4.2: note on applying plan B of an already-identified design risk when its upfront cost is trivial, instead of "trying first" the path the design itself flagged as likely to fail.
- ✅ **Applied** — §4.2 (under the Docs Agent): note on a verifiable checklist for Docs — do not report tasks as complete without direct evidence (grep/read), given the pattern of 2 consecutive features with Docs failing in opposite directions (overreached in 0004, fell short in 0003).
- ⚠️ **Flagged, NOT applied (high impact, pending user confirmation, already asked in the chat)**: the CLAUDE.md §8 table still lists `claude-fable-5` for the Architect despite the user's feedback after SPEC 0004; this orchestration (0003) already used `claude-opus-4-8` in practice. The table needs updating to reflect reality, but it is a model-assignment change that the user must confirm explicitly, not apply unilaterally here.
