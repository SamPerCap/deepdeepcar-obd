# SPEC: Sensor Data Parser — ODX Formula Translation

## Objective
Implement a parser that converts raw CAN bus bytes (obtained via UDS in SPEC 0003) into readable values (pressure in bar, current in mA, temperature in °C) using ODX formulas for the Seat Ibiza MQB A0.

## Problem/Context
UDS returns raw bytes (e.g. `[0x18]`), but the user sees "18" on screen, not "12.0 bar". VAG vehicles use ODX files that contain conversion formulas (e.g. `pressure = byte × 0.5`). Without this parser:
- Raw data without meaning
- Impossible to compare against specifications (normal range: 5-16 bar)
- Cannot tell whether there is a fault (low, high, or normal pressure)

This is the bridge between technical data (UDS/CAN) and functional diagnostics.

## Functional Requirements

- [x] FR1: Translate IDE00193 (bytes → pressure in bar)
- [x] FR2: Translate IDE00201 (bytes → current in mA)
- [x] FR3: Translate IDE00202 (bytes → ON/OFF boolean state)
- [x] FR4: Support multiple formula types (linear, lookup table, bits)
- [x] FR5: Validate range: if the value is outside spec, mark as "Out of Range"
- [x] FR6: Return a structured object: { value, unit, range, isInRange }
- [x] FR7: Handle errors: invalid bytes, formula not found
- [x] FR8: Scalable: add new DIDs without recompiling

## Non-Functional Requirements

- Performance: Translation < 10ms per sensor
- Precision: Accuracy ±0.1 units (bar, mA, etc.)
- Scalability: Support 100+ ODX formulas
- Maintainability: Formulas in JSON/DB, not hardcoded

## Acceptance Criteria

- [x] AC1: translate('IDE00193', Buffer([0x18])) → { value: 12.0, unit: 'bar' } (via ISensorParser parse())
- [x] AC2: translate('IDE00201', Buffer([0x32])) → { value: 50, unit: 'mA' }
- [x] AC3: translate('IDE00202', Buffer([0x01])) → { value: 1, unit: 'boolean' } (0|1, not true)
- [x] AC4: Out-of-range sensor (pressure 1.0 bar) → { ..., isInRange: false } (isWithinRange())
- [x] AC5: Non-existent DID → throw FormulaNotFoundError (extends ODXError)
- [x] AC6: Invalid byte (empty buffer) → throw InvalidSensorDataError (extends ParseError)
- [x] AC7: Multiple formula types tested (LINEAR, BITFIELD, compile-time safe strategies)
- [x] AC8: Tests cover: success, error, range, types (191 backend tests, 100% statements/90% branch new)

## Architectural Constraints

- **SOLID**: ISensorParser interface (Core) + ODXTranslator implementation (Infrastructure)
- **Clean Arch**: Services inject ISensorParser
- **Scalability**: Formulas in JSON config or DB, not a giant switch/if
- **DDD**: SensorValue VO validates range, not ParseResult

## Domain Entities & Value Objects

### Value Objects (Core)
- `SensorValue` (update SPEC 0001)
  - value (number)
  - unit (string: 'bar', 'mA', 'degC', 'boolean', etc.)
  - normalRange ({ min, max })
  - isInRange (computed: value >= min && value <= max)

- `ODXFormula` (config)
  - did (string: 'IDE00193')
  - name (string: 'Presión refrigerante')
  - type (enum: 'LINEAR' | 'LOOKUP' | 'BITFIELD')
  - formula (if LINEAR: `value = byte × scale + offset`)
  - unit (string)
  - normalRange ({ min: 5, max: 16 })

### Exceptions (Core)
- `ODXError` (formula not found)
- `ParseError` (invalid data)

## Services Involved

### Infrastructure
- `ODXTranslator` implements `ISensorParser`
  - translate(did: string, rawBytes: Buffer): SensorValue
  - getFormula(did: string): ODXFormula

### Application
- `SensorReadingService` (update SPEC 0003)
  - readSensor(did): Promise<SensorValue>
  - (Now: openSession → read UDS → translate bytes → returns SensorValue)

## Business Rules

- BR1: Normal HVAC pressure: 5-16 bar (alarm if <2 or >25)
- BR2: Valid current: 0-300 mA
- BR3: ON/OFF state is boolean, not numeric
- BR4: If the byte is 0xFF or 0x00 (special values), it may mean an ECU error
- BR5: Minimum precision: 0.1 units (do not return 12.0000001 bar)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Backend (Express)                               │
│ ┌───────────────────────────────────────────┐   │
│ │ SensorReadingService.readSensor('IDE00193')  │
│ │ ├─ UDS: openSession()                    │   │
│ │ ├─ UDS: readDataByIdentifier('IDE00193')│   │
│ │ │  → Buffer: [0x18]                     │   │
│ │ └─ UDS: closeSession()                   │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Raw bytes                          │
│ ┌───────────────────────────────────────────┐   │
│ │ ODXTranslator.translate('IDE00193', [0x18]) │
│ │ ├─ Look up formula IDE00193             │   │
│ │ │  { type: LINEAR, scale: 0.5, offset: 0 } │
│ │ ├─ Compute: 0x18 × 0.5 + 0 = 12.0     │   │
│ │ ├─ Validate range: 12.0 in [5, 16] ✓   │   │
│ │ └─ Return SensorValue                   │   │
│ │  { value: 12.0, unit: 'bar',           │   │
│ │    normalRange: [5, 16],                │   │
│ │    isInRange: true }                    │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Human-readable value               │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP Response:                            │   │
│ │ { value: 12.0, unit: 'bar', isInRange: true }│
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

## Affected Files

### Core
- ✅ `packages/backend/src/core/exceptions/odx_error.ts` (new: ODXError, FormulaNotFoundError, InvalidFormulaConfigError)
- ✅ `packages/backend/src/core/exceptions/parse_error.ts` (modified: +InvalidSensorDataError)
- ✅ `packages/backend/src/core/interfaces/sensor_parser.ts` (existing, no changes needed — already defined)

### Infrastructure
- ✅ `packages/backend/src/infrastructure/odx_formula_schema.ts` (new: Zod schemas, discriminated union)
- ✅ `packages/backend/src/infrastructure/odx_formula_strategies.ts` (new: typed strategy map, exhaustive compile-time)
- ✅ `packages/backend/src/infrastructure/odx_formula_loader.ts` (new: loadOdxFormulas() + fail-fast validation)
- ✅ `packages/backend/src/infrastructure/odx_translator.ts` (new: ODXTranslator implements ISensorParser)
- ✅ `packages/backend/src/infrastructure/odx_formulas.json` (new: config with IDE00193, IDE00201, IDE00202)

### DI Container
- ✅ `packages/backend/src/di_container.ts` (modified: binding TYPES.SensorParser → ODXTranslator singleton)

### Build
- ✅ `package.json` backend (modified: script copy:assets copies src/**/*.json to dist/)

### Shared (No changes needed)
- ✅ `packages/shared/src/dto.ts` (verified: SensorReadingDTO already has required fields)

## Deviations vs Original Plan

1. **ODX adapter structure**: layered design (schema → strategies → loader → translator) instead of a single `odx_translator.ts` file. Advantage: compile-time exhaustiveness (OCP), maintainability.
2. **Method `parse()` vs `translate()`**: the SPEC used `translate()`, but `ISensorParser` already defines `parse()` → mapped directly.
3. **`SensorValue` VO vs `sensor_reading.ts`**: the VO lives in `sensor_reading.ts`, not in `sensor_value.ts`. Properties: `value`, `unit`, `normalRange: [min, max]` (tuple), method `isWithinRange()` (not an `isInRange` property).
4. **Booleans**: represented as `1|0` (number) with `unit: 'boolean'`, not as a primitive `boolean` (Architect's decision D3 for uniformity).
5. **SPEC 0003 (SensorReadingService)**: descoped. ODXTranslator is self-contained; 0003 will consume it via `ISensorParser` when implemented.

## Required Tests

### Unit Tests
- [ ] ODXTranslator.translate() LINEAR → correct value
- [ ] Formula: value = 0x18 × 0.5 = 12.0 ✓
- [ ] Formula: value = 0x32 (hex 50) = 50 mA ✓
- [ ] Boolean: 0x01 = true, 0x00 = false
- [ ] Range validation: 12.0 in [5, 16] = true
- [ ] Range validation: 1.0 in [5, 16] = false (isInRange: false)
- [ ] DID not found → throw ODXError
- [ ] Empty buffer → throw ParseError
- [ ] Precision: returns 12.0, not 12.000000001

### Integration Tests
- [ ] ODXTranslator with multiple DIDs
- [ ] Full read: UDS → ODX → SensorValue
- [ ] Mock: [IDE00193: 0x18] → 12.0 bar

## Estimated Effort
- [X] M (1-2 days)
- [ ] L (3-5 days)

**Expected agent wall-clock**: ~100-120 minutes

---

## Technical Notes

### ODX Formula Types

```typescript
// LINEAR: value = byte × scale + offset
{
  did: 'IDE00193',
  type: 'LINEAR',
  scale: 0.5,
  offset: 0,
  // 0x18 × 0.5 + 0 = 12.0 bar
}

// BITFIELD: extracts specific bits
{
  did: 'IDE00202',
  type: 'BITFIELD',
  bitPosition: 0,
  // Bit 0 = ON/OFF state
  // 0x01 → bit 0 = 1 → true
}

// LOOKUP TABLE: value → meaning mapping
{
  did: 'IDE00301',
  type: 'LOOKUP',
  table: {
    '0x00': 'Idle',
    '0x01': 'Running',
    '0x02': 'Error'
  }
}
```

### ODX Config File

```json
// packages/backend/src/infrastructure/odx_formulas.json
{
  "IDE00193": {
    "name": "Presión Refrigerante HVAC",
    "type": "LINEAR",
    "scale": 0.5,
    "offset": 0,
    "unit": "bar",
    "normalRange": { "min": 5, "max": 16 }
  },
  "IDE00201": {
    "name": "Corriente N280 Compresor",
    "type": "LINEAR",
    "scale": 1,
    "offset": 0,
    "unit": "mA",
    "normalRange": { "min": 0, "max": 300 }
  },
  "IDE00202": {
    "name": "Estado Activación Compresor",
    "type": "BITFIELD",
    "bitPosition": 0,
    "unit": "boolean",
    "normalRange": null
  }
}
```

### Implementation Pattern

```typescript
// packages/backend/src/infrastructure/odx_translator.ts
import { ISensorParser } from '@/core/interfaces'
import { SensorValue } from '@/core/value_objects'
import formulas from './odx_formulas.json'

@injectable()
export class ODXTranslator implements ISensorParser {
  translate(did: string, rawBytes: Buffer): SensorValue {
    const formula = formulas[did]
    if (!formula) throw new ODXError(`DID ${did} not found`)
    if (!rawBytes || rawBytes.length === 0) throw new ParseError('Invalid data')

    let value: number
    switch (formula.type) {
      case 'LINEAR':
        value = rawBytes[0] * formula.scale + formula.offset
        break
      case 'BITFIELD':
        value = (rawBytes[0] >> formula.bitPosition) & 1
        break
      // ... other types
    }

    // Round to precision
    value = Math.round(value * 10) / 10

    const isInRange = formula.normalRange
      ? value >= formula.normalRange.min && value <= formula.normalRange.max
      : true

    return {
      value,
      unit: formula.unit,
      normalRange: formula.normalRange,
      isInRange
    }
  }
}
```

## Design Decisions

- **JSON config**: Easy to update without recompiling
- **Multiple formula types**: Future-proof for the Bosch ODX loader
- **SensorValue VO**: Encapsulates range logic, not a generic ParseResult
- **Precision rounding**: Avoids 12.000000001 on screen
- **Specific exceptions**: ODXError vs ParseError vs TimeoutError

## Future Roadmap

- **Phase 2**: Load formulas from a real ODX file (Bosch format)
- **Phase 3**: DB-backed formula storage (add DIDs without a code change)
- **Phase 4**: Predictive analytics (pressure vs time curves)
- **BR4 (descoped)**: Plausibility flags for 0xFF/0x00 as an ECU error (Architect's decision D10 — depends on DID-specific analysis)

## Reconciliation with the current domain (Step 1 — 2026-07-03)

Verified against the real `packages/backend/src` before orchestrating. Discrepancies found and scope decisions:

1. **SPEC 0003 (UDS Handler) is NOT implemented** — it is in `specs/active/` but `uds_handler.ts`, `UDSResponse` and `SensorReadingService` do not exist in the code. Therefore:
   - The "update" to `application/services/sensor_reading_service.ts` (there is nothing to update) and the integration test "Full read: UDS → ODX → SensorValue" are **descoped** from this SPEC.
   - `ODXTranslator` is self-contained (`did + Buffer → SensorValue`) and is implemented standalone; SPEC 0003 will consume it via `ISensorParser` when it is implemented.
2. **`ISensorParser` already exists** (`core/interfaces/sensor_parser.ts`) with signature `parse(did: string, rawBytes: Buffer): SensorValueLike` — the SPEC's method (`translate`) maps to the existing `parse`. The interface is not renamed.
3. **`SensorValue` already exists** in `core/value_objects/sensor_reading.ts` (not in `sensor_value.ts` as the SPEC says): the range is a tuple `[min, max]` (not `{min, max}`), and out-of-range is exposed via the method `isWithinRange()` (not an `isInRange` property). The ACs are interpreted against the real API. `value` is `number`: the ON/OFF state (AC3) is represented as `1/0` with `unit: 'boolean'` (final decision of the Architect).
4. **`ParseError` already exists** as an abstract base class in `core/exceptions/parse_error.ts` — the new errors (`ODXError`, invalid buffer) must integrate with that hierarchy, not create a new `parse_error.ts`.
5. **`SensorReadingDTO` already exists** in `packages/shared/src/dto.ts` with `status: 'OK' | 'OUT_OF_RANGE'` — verify whether it really needs changes instead of assuming the "update".
6. **`di_container.ts` already reserves `TYPES.SensorParser`** — the `ODXTranslator` binding goes there.
7. `infrastructure/odx_translator.ts` is listed as "update" in the SPEC but **does not exist** → it is a new file.

## Retrospective

_(Completed by the Retrospective Agent after implementation)_

### What went wrong
- **Tests + Dev hit the account session limit midway through the parallel run**: both final reports were lost ("You've hit your session limit"), with no explicit signal of whether the work had finished or been left half-done. It was not a failure of the SPEC process or the design — it was an account infrastructure limit, but it did create a moment of real uncertainty for the orchestrator (relaunch blindly or verify first?).
- **Docs wrote the SPEC 0004 entry in `docs/RETROSPECTIVE.md`** (scope overstep): the orchestrator's prompt asked it to "consolidate documentation" and Docs interpreted that the retrospective log was within that scope, when that section is the exclusive responsibility of the Retrospective Agent. The entry it left did not know about the session limit incident, nor the Tests/Dev parallel run going green on the first try, nor the Architect's fable→opus model change — information only the orchestrator had because it lived the full chronology.
- **Docs reported a schema conflict in `PROJECT_METADATA.json`** ("file was modified by a linter to a different schema structure... my edits were overwritten") without making clear what was actually persisted. Verified in this pass: the file still had SPEC 0002's data (`completed: 2`, `total: 8`) with no 0004 entry in `completed_list`, nor an update of `active_list`/`backlog_list` reflecting 0003 active and only 3 items in the backlog — Docs' conflict did translate into stale data, not just a cosmetic warning.

### What can be improved/optimized
- **Recovery from agent cutoffs without relaunching blindly**: when Tests and Dev lost their final report due to the session limit, the orchestrator inspected the disk (6 production files + DI binding + copy:assets + 3 test files + extension of `di_container.test.ts`) and ran typecheck + the suite itself instead of re-running both agents from scratch. Result: saved a full re-run of 2 agents, and confirmation that the work on disk was already complete and correct (191/191 tests, clean typecheck). This pattern deserves to be documented as a standard procedure, not as a one-off improvisation (see action on CLAUDE.md below).
- **Exact Architect contracts as the enabler of the green-on-first-try parallel run**: Tests and Dev worked on disjoint files (`tests/unit/*` vs `src/*`) without seeing each other, and still 191/191 tests passed on the first try with no red→green iteration. The identifiable root cause is that the Architect's design (12 decisions D1-D12) specified signatures, exception names and contracts precisely enough for both agents, without direct coordination, to produce compatible code and tests. This was not luck — it is a replicable pattern worth naming explicitly in the workflow.
- **Delimit the scope of Docs vs Retrospective**: the instruction "consolidate documentation" is ambiguous about whether it includes the process log. It must be explicitly excluded.
- **Verify PROJECT_METADATA.json after conflicts reported by an agent**: when an agent (any, not just Docs) reports that its write was overwritten or conflicted, the next pass (in this case, Retrospective) must verify the real content of the file, not assume the conflict was resolved correctly just because the agent mentioned it. Confirmed here: the file had been left outdated.

### Estimation accuracy
- SPEC estimate: M (1-2 person-days) / ~100-120 min agent wall-clock.
- Actual: **~28 minutes of summed active agent wall-clock** (Architect ~8 + Tests ~5-6 + Dev ~5-6 in parallel with Tests + Review ~2.5 + Docs ~6.5), plus the orchestrator's own orchestration/verification time (not measured precisely, but less than the agent work).
- Deviation: **significant** — actual active agent time is ~4x below the 100-120 min estimate. Interpretation note: Tests and Dev ran in parallel (they do not add linearly to the wall-clock perceived by the user), and the original estimate probably assumed more sequential execution or more back-and-forth iterations than actually occurred (here: zero red→green iterations). There is not yet enough evidence (only 2 datapoints: SPEC 0001 ~100 min actual vs ~90-120 estimated, aligned; SPEC 0004 ~28 min active vs 100-120 estimated, far below) to know whether the pattern will repeat — it could be specific to this feature (unusually precise Architect design + effective parallelism) rather than a systematic overestimation by the process. A calibration note is added to CLAUDE.md §4.1 with both datapoints, without yet turning it into an automatic estimate adjustment.

### Patterns for a reusable skill
1. `zod-discriminated-union-strategy`: Zod + typed map for compile-time exhaustiveness — already documented by Docs, confirmed here as a valid process pattern (it allowed Review to find no OCP violations).
2. `fail-fast-config-loader`: loader with Zod validation + DI singleton, a direct candidate for any future feature that loads JSON config at runtime (0005, 0007).
3. **New — `disk-state-recovery-on-agent-cutoff`**: recovery procedure when an agent loses its final report due to a session cutoff (inspect files + timestamps on disk, run own verification before deciding to relaunch). It is not a code pattern but an orchestration process pattern — candidate to become explicit reusable steps in `/orchestrate-feature` of any project, not just Coche.

### Action on CLAUDE.md / templates
- ✅ **Applied** — §4.2: added a note on recovery from agent cutoffs (inspect disk + verify before relaunching).
- ✅ **Applied** — §4.2: documented the exact-contracts + disjoint-files pattern that allowed the Tests+Dev parallel run to come out green on the first try.
- ✅ **Applied** — §4.2 (note under the Docs Agent): explicitly excluded `docs/RETROSPECTIVE.md` from Docs' scope — it belongs to Retrospective.
- ✅ **Applied** — §4.1: wall-clock calibration note with the two available datapoints (0001 aligned, 0004 far below), without turning it into an automatic rule — insufficient evidence so far.
- ⚠️ **Flagged, NOT applied** — the practice of diffing "Affected Files"/"Services Involved" against the real tree before moving a SPEC to `completed/` (proposed in the SPEC 0002 retrospective, marked as pending user confirmation in CLAUDE.md §4.2) **was** executed in this orchestration via explicit instruction from the orchestrator, and worked well (see the "Deviations vs Original Plan" section above, with 5 precisely documented deviations). The user is recommended to confirm it as a permanent Docs Agent step — but that confirmation is still pending and is not applied unilaterally here, as the original note requested.
