# AGENTS — Commands for Feature Orchestration

Quick reference of agents for executing SPECs with `/orchestrate-feature`.

## General Flow

```
/orchestrate-feature Coche [NNNN]
  ↓
5 agents in parallel:
  ├─ Architect (Opus) — TypeScript/SOLID design
  ├─ Tests (Sonnet) — Jest/Detox specs
  ├─ Dev (Sonnet) — Implementation
  ├─ Review (Sonnet) — SOLID/types validation
  └─ Docs (Haiku) — Documentation
  ↓
Retrospective (Sonnet) — Process analysis [MANDATORY]
  ↓
Feature completed ✓
```

## Individual Agents

### Architect (claude-opus-4-8)

**Responsibilities**:
- Design of entities/services respecting SOLID
- Proposal of interfaces (`IDeviceConnector`, etc.)
- Folder architecture
- Justification of decisions

**Input**: SPEC + domain context

**Output**: Design document with TypeScript examples

**Example Prompt**:
```
You are the Architect of Coche. Read SPEC 0002 (BLE Connection Manager).

Your task:
1. Propose folder and file structure
2. Define interfaces (@deepdeepcar/backend/src/core/interfaces)
3. Propose classes in infrastructure/ (BLEConnection)
4. Validate SOLID: SRP (one class = one responsibility)
5. Validate DI: inject IDeviceConnector, not new BLEConnection()
6. Decide: type casting, error handling, timeouts?
7. Document trade-offs

Reference: CLAUDE.md §3 (structure), §6 (conventions)
```

### Tests (claude-sonnet-4-6)

**Responsibilities**:
- Jest test cases (backend)
- Detox E2E (mobile)
- Adapter mocking (Sinon, Jest mocks)
- Coverage target > 80%

**Input**: SPEC + Architect's design

**Output**: *.test.ts files with complete cases

**Example Prompt**:
```
You are the Tests Agent of Coche. Read SPEC 0002.

Your task:
1. Write Jest tests for BLEConnection
2. Mock IDeviceConnector (do not connect for real)
3. Cases: successful connection, timeout, error, disconnection
4. Write integration tests: Express GET /health
5. If applicable: Detox E2E for mobile

Conventions: see CLAUDE.md §6 (naming, folders)
Goal: > 80% coverage
```

### Dev (claude-sonnet-4-6)

**Responsibilities**:
- Clean implementation (code)
- TypeScript strict mode
- Explicit error handling
- Logging with winston/console

**Input**: SPEC + design + tests (red → green)

**Output**: Working code in src/

**Example Prompt**:
```
You are the Dev Agent of Coche. Read SPEC 0002.

Your task:
1. Implement BLEConnection according to the Architect's design
2. Follow the tests (red → green)
3. TypeScript strict: noImplicitAny, strictNullChecks
4. Meaningful names: methodName() not fn()
5. Small functions: max 20 lines
6. Error handling: do not swallow exceptions
7. Logging: winston.logger.info()

Reference: CLAUDE.md §6 (conventions), PROJECT_DEFINITION.md §3 (arch)
```

### Review (claude-sonnet-4-6)

**Responsibilities**:
- Validates SOLID principles (SRP, DIP, etc.)
- Correct TypeScript types
- Clean Code (naming, DRY, small functions)
- Compatibility with Clean Architecture

**Input**: SPEC + Dev's code

**Output**: List of findings (if any) or approval

**Example Prompt**:
```
You are the Review Agent of Coche.

Validate Dev's code against:

1. SOLID:
   - SRP: does BLEConnection only handle BLE?
   - DIP: does it inject IDeviceConnector?
   - OCP: extensible without modifying existing code?

2. TypeScript:
   - strict types (no any)?
   - null checks?

3. Clean Code:
   - clear names?
   - functions < 20 lines?
   - DRY (no repetition)?

4. Clean Architecture:
   - dependencies pointing inward?
   - domain logic in core/?
   - infrastructure decoupled?

If there are issues: document them and send back. If ok: approve.
```

### Docs (claude-haiku-4-5)

**Responsibilities**:
- Updates SPEC → `specs/completed/`
- Documents in `docs/ARCHITECTURE.md`
- Updates the web docs `docs/index.html`
- Knowledge System (`docs/PROJECT_METADATA.json`, `docs/KNOWLEDGE_MAP.md`)

**Input**: Completed SPEC + finished code

**Output**: Complete documentation

**Example Prompt**:
```
You are the Docs Agent of Coche.

Your task:
1. Move SPEC 0002 → specs/completed/
2. Update docs/ARCHITECTURE.md: add BLEConnection
3. Create/update docs/index.html: BLE section
4. Update docs/PROJECT_METADATA.json: specs_completed++, test_count
5. Update docs/QUICK_REFERENCE.md: DI container pattern

Reference: CLAUDE.md §4.4.1 (web standards), §4.4 (docs agent)
```

### Retrospective (claude-sonnet-4-6) [MANDATORY]

**Responsibilities**:
- Analyzes THE PROCESS (not the code)
- How many iterations did Dev need before Review approved?
- What ambiguity in the SPEC caused rework?
- Which patterns repeat across multiple features?
- **Does the workflow itself (CLAUDE.md, SPEC template) need changes?**
- EDITS CLAUDE.md directly if it detects improvements

**Input**: SPEC + code + tests + docs + Dev/Review iterations

**Output**: Retrospective section in the SPEC + entry in docs/RETROSPECTIVE.md + changes to CLAUDE.md (if applicable)

**Example Prompt**:
```
You are the Retrospective Agent of Coche. Runs MANDATORILY.

Your task (NO EXCEPTIONS):
1. What went wrong in the process?
   - How many rounds did Review reject Dev? Why?
   - Was the SPEC ambiguous? What was missing?
   - Were the tests insufficient?

2. What to optimize?
   - Repeated patterns (extract to helper)?
   - Do agents need more/less capacity?
   - Does the SPEC template need a new section?
   - Was the agent order (parallel vs sequential) optimal?

3. Does the workflow itself (CLAUDE.md, §4.3, §4.4) need a change?
   - Was step 1b (deletable-code reconciliation) useful?
   - Should architecture SPEC 0001 be MORE detailed?
   - Is a "critical decisions alignment" step missing?
   - **If so: EDIT CLAUDE.md directly, do not just suggest**

4. Estimation accuracy:
   - SPEC said "M (1-2 days)" was it accurate?
   - Actual vs estimated wall-clock

Reference: CLAUDE.md §4.4.2 (retrospective standard)

OUTPUT: 
- Retrospective section in the completed SPEC
- Entry in docs/RETROSPECTIVE.md
- (If applicable) changes to CLAUDE.md → user reviews + commits
```

---

## Orchestration Examples

### SPEC 0001: Architecture Foundation

```
/orchestrate-feature Coche 0001

Architect:
  - Proposes monorepo structure
  - Designs DI container (Inversify)
  - Defines IDeviceConnector, IProtocolHandler

Tests:
  - Unit tests for DI container
  - Adapter mocks

Dev:
  - Implements Express app factory
  - Creates folder structure
  - Route GET /health

Review:
  - Validates SOLID in DI setup
  - Validates TypeScript types

Docs:
  - Complete ARCHITECTURE.md
  - Initial index.html

Retrospective:
  - Documents whether the DI container was complex
  - Does it need additional Inversify docs?
```

### SPEC 0002: BLE Connection Manager

```
/orchestrate-feature Coche 0002

Architect:
  - Proposes BLEConnection implements IDeviceConnector
  - Designs flow: scan → connect → disconnect
  - Error handling for BLE timeouts

Tests:
  - Mock of react-native-ble-plx
  - Cases: successful connection, timeout, device not found

Dev:
  - Implements BLEConnection class
  - Scan, connect, disconnect, send methods
  - Logging with winston

Review:
  - Validates that IDeviceConnector is properly injected
  - Validates error handling (no silent catches)

Docs:
  - Documents BLE flow in ARCHITECTURE.md
  - Adds to docs/QUICK_REFERENCE.md: "How to add a new adapter"

Retrospective:
  - Did the SPEC specify the Vgate UUIDs correctly?
  - Is there duplicable code for other adapters (Serial)?
```

---

## Post-Orchestration Checklist

- [ ] All tests pass (`npm test`)
- [ ] TypeScript strict (`npm run type-check`)
- [ ] SPEC moved to `specs/completed/`
- [ ] Web documentation updated (`docs/index.html`)
- [ ] Knowledge system updated (`docs/PROJECT_METADATA.json`)
- [ ] Retrospective documented
- [ ] Ready for next SPEC

---

## Recommended Agent Stack

| SPEC Type | Architect | Tests | Dev | Review | Docs | Retrospective |
|-----------|-----------|-------|-----|--------|------|----------------|
| Large feature | ✅ Opus | ✅ Sonnet | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Small feature | ✅ Opus | ⚠️ Haiku (if very simple) | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Config-only SPEC | Merge A+D | Replace with manual verify | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Pure documentation | Combine A+Dev (deep reading) | Manual verification | - | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |

---

**Last updated**: 2026-07-02  
**Reference**: CLAUDE.md §4.4, §9
