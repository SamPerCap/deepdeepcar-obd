# SPEC: Architecture Foundation & Monorepo Scaffolding

## Objective
Establish the base structure of the TypeScript monorepo (Lerna + Yarn Workspaces) with Clean Architecture, a DI container, and initial scaffolding for backend (Express), mobile (Expo), and shared packages.

## Problem/Context
Without a defined architecture, the code grows disorganized and it becomes hard to:
- Share types/DTOs between backend and mobile
- Maintain SOLID principles as services grow
- Scale to new adapters (serial, WiFi, etc.)
- Test without hardcoded dependencies

## Functional Requirements

- [ ] FR1: Create a monorepo structure with 3 packages: `backend`, `mobile`, `shared`
- [ ] FR2: Implement a DI container (Inversify) in the backend to inject adapters (BLE, Serial, UDS)
- [ ] FR3: Define core interfaces (`IDeviceConnector`, `IProtocolHandler`, `ISensorParser`)
- [ ] FR4: Initial Express app scaffolding with a GET `/health` route
- [ ] FR5: Initial Expo app scaffolding with an empty Home route
- [ ] FR6: Shared package with base DTOs (DeviceReadingDTO, SensorDTO)
- [ ] FR7: Base TypeORM migration for the `devices`, `sensors`, `readings` tables

## Non-Functional Requirements

- Performance: Health check < 50ms
- Scalability: the DI container supports 20+ injections without overhead
- Compliance: TypeScript strict mode in all packages
- Documentation: ARCHITECTURE.md details layers + dependencies

## Acceptance Criteria

- [ ] AC1: `yarn install` at the root installs all dependencies (workspaces work)
- [ ] AC2: `yarn dev` in backend starts Express on port 3000, GET `/health` returns `{"status": "ok"}`
- [ ] AC3: `yarn start` in mobile opens Expo Go without errors
- [ ] AC4: the `shared` package exports `DeviceReadingDTO`, `SensorDTO` usable in backend and mobile
- [ ] AC5: the DI container allows registering `BLEConnection`, `SerialConnection` and injecting them into `ScanService` without hardcoding
- [ ] AC6: TypeORM migrations create the `devices` table (id, address, name, createdAt)
- [ ] AC7: Unit tests pass for dependency injection (adapter mocks)
- [ ] AC8: ARCHITECTURE.md documentation explains the 4 layers + examples of how to add a new adapter

## Architectural Constraints

- **SOLID**: SRP (each class does one thing), DI (no `new` inside services)
- **Clean Architecture**: Dependencies point toward Core, no layer depends on HTTP
- **TypeScript strict**: `noImplicitAny: true`, `strictNullChecks: true`
- **Do not break**: Mobile and backend share types via `shared`, but **ZERO logic code in shared** (only types/DTOs)

## Domain Entities & Value Objects

### Entities (Core)
- `Device` (uuid, address, name, status, lastConnected)
- `Sensor` (uuid, deviceId, did, name, unit)
- `SensorReading` (uuid, sensorId, value, timestamp, status)

### Value Objects (Core)
- `BLEAddress` (validates MAC format: XX:XX:XX:XX:XX:XX)
- `SensorValue` (value: number, unit: string, range: [min, max])
- `DiagnosticIdentifier` (DID such as IDE00193, validates hex format)

### Interfaces (Core)
```typescript
interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  isConnected(): boolean
  send(data: Buffer): Promise<Buffer>
}

interface IProtocolHandler {
  openSession(sessionType: 'extended' | 'standard'): Promise<void>
  readDataByIdentifier(did: string): Promise<Buffer>
  closeSession(): Promise<void>
}

interface ISensorParser {
  parse(did: string, rawBytes: Buffer): SensorValue
}
```

## Services Involved

### Backend
- `ScanService` — orchestrates connection + reading (injects `IDeviceConnector`, `IProtocolHandler`)
- `HealthCheckService` — checks system status
- `DeviceRepository` — DB access via TypeORM

### Mobile
- None yet (scaffolding only)

### Shared
- None (types only)

## Business Rules

- BR1: A `Device` can connect to an adapter (BLE, Serial) depending on its type
- BR2: A `Sensor` identifies a data point in a vehicle (via `did` such as IDE00193)
- BR3: A `SensorReading` records value, unit, timestamp (traceable for auditing)

## Data Flow

```
┌─────────────────────────────────────────────┐
│ Mobile (React Native)                       │
│ ┌───────────────────────────────────────┐   │
│ │ HomeScreen.tsx (empty, scaffold)      │   │
│ └───────────────────────────────────────┘   │
└─────────────────────────────────────────────┘
                    ↓ HTTP
┌─────────────────────────────────────────────┐
│ Backend (Express)                           │
│ ┌───────────────────────────────────────┐   │
│ │ GET /health                           │   │
│ │ → HealthCheckService.check()          │   │
│ │ → {status: "ok"}                      │   │
│ └───────────────────────────────────────┘   │
│                                             │
│ DI Container (Inversify)                    │
│ ├─ IDeviceConnector → BLEConnection        │
│ ├─ IProtocolHandler → UDSHandler           │
│ └─ ISensorParser → ODXTranslator           │
│                                             │
│ ScanService (injects adapters)              │
│ ├─ connect device                           │
│ ├─ open UDS session                         │
│ └─ read sensors                             │
│                                             │
│ Database (PostgreSQL + TypeORM)             │
│ ├─ devices table                           │
│ ├─ sensors table                           │
│ └─ readings table                          │
└─────────────────────────────────────────────┘
                    ↓ BLE/Serial
┌─────────────────────────────────────────────┐
│ Vgate iCar Pro                              │
│ (Bluetooth 4.0)                             │
└─────────────────────────────────────────────┘
                    ↓ CAN Bus
                Vehicle (Seat Ibiza)
```

## Affected Files

### Backend
- ✅ `packages/backend/src/core/entities/device.ts` (new)
- ✅ `packages/backend/src/core/interfaces/device_connector.ts` (new)
- ✅ `packages/backend/src/core/value_objects/ble_address.ts` (new)
- ✅ `packages/backend/src/infrastructure/ble_connection.ts` (new, stub)
- ✅ `packages/backend/src/application/services/scan_service.ts` (new)
- ✅ `packages/backend/src/application/services/health_check_service.ts` (new)
- ✅ `packages/backend/src/api/routes/health.ts` (new)
- ✅ `packages/backend/src/main.ts` (new, Express app factory)
- ✅ `packages/backend/src/config.ts` (new)
- ✅ `packages/backend/src/di_container.ts` (new, Inversify setup)
- ✅ `packages/backend/package.json` (new)
- ✅ `packages/backend/tsconfig.json` (new)
- ✅ `packages/backend/Dockerfile` (new)

### Mobile
- ✅ `packages/mobile/src/screens/HomeScreen.tsx` (new, empty)
- ✅ `packages/mobile/src/App.tsx` (new, scaffold)
- ✅ `packages/mobile/app.json` (new, Expo config)
- ✅ `packages/mobile/package.json` (new)
- ✅ `packages/mobile/tsconfig.json` (new)
- ✅ `packages/mobile/eas.json` (new, build config)

### Shared
- ✅ `packages/shared/src/dto.ts` (new, DeviceReadingDTO, SensorDTO)
- ✅ `packages/shared/src/entities.ts` (new, type exports)
- ✅ `packages/shared/package.json` (new)
- ✅ `packages/shared/tsconfig.json` (new)

### Root
- ✅ `package.json` (new, workspaces + scripts)
- ✅ `lerna.json` (new, monorepo config)
- ✅ `tsconfig.json` (new, root config)
- ✅ `docker-compose.yml` (new)
- ✅ `.env.example` (new)
- ✅ `.gitignore` (new)

### Documentation
- ✅ `docs/ARCHITECTURE.md` (new, layers + DI explanation)

## Required Tests

### Unit Tests (Backend)
- [ ] `ScanService` with mock `IDeviceConnector` — verifies it calls `connect(address)`
- [ ] `BLEAddress` VO — validates MAC format (✓ XX:XX:XX:XX:XX:XX, ✗ invalid)
- [ ] DI container — registers 5 adapters without conflict

### Integration Tests
- [ ] Express GET `/health` returns `200 {status: "ok"}`
- [ ] TypeORM migration creates the `devices` table with the correct columns

### Mobile Tests
- [ ] HomeScreen renders without crashing

## Estimated Effort
- [X] M (1-2 days)
- [ ] L (3-5 days)

**Expected agent wall-clock**: ~90-120 minutes (agents in parallel)

---

## Technical Notes

### Inversify DI Container

```typescript
// src/di_container.ts
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'
import { BLEConnection } from '@/infrastructure'

const container = new Container()

// Register implementations
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)
  .inSingletonScope() // Reuse instance

export { container }
```

**Advantage**: If we add `SerialConnection`, we only change the binding; `ScanService` is untouched.

### TypeORM Migrations

```typescript
// infrastructure/database/migrations/1720000000000-CreateDevicesTable.ts
export class CreateDevicesTable implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.createTable(new Table({
      name: 'devices',
      columns: [
        { name: 'id', type: 'uuid', isPrimary: true },
        { name: 'address', type: 'varchar', isUnique: true },
        { name: 'name', type: 'varchar' },
        { name: 'createdAt', type: 'timestamp', default: 'CURRENT_TIMESTAMP' }
      ]
    }))
  }
}
```

### Shared Types

```typescript
// packages/shared/src/dto.ts
export interface DeviceReadingDTO {
  deviceId: string
  sensorId: string
  value: number
  unit: string
  timestamp: ISO8601
}
```

**Frontend and backend import from the same place — zero duplication.**

---

## Deliverables

1. ✅ Monorepo structure created (packages/backend, mobile, shared)
2. ✅ Functional DI container (Inversify)
3. ✅ Express health check endpoint
4. ✅ Expo app scaffold
5. ✅ Shared DTOs package
6. ✅ TypeORM migrations (devices table)
7. ✅ tests.ts to verify the DI container
8. ✅ Complete ARCHITECTURE.md
9. ✅ README.md with setup instructions

## Design Decisions

- **Inversify vs. manual DI**: Inversify is more scalable for 20+ injections
- **Lerna vs. nx**: Lerna is lighter, enough for an MVP
- **Express vs. Fastify**: Express is more mature, Fastify is faster (refactor later if needed)
- **TypeORM vs. Prisma**: TypeORM integrates better with dependency injection

---

## Retrospective

### What went well
- Clear monorepo structure from the start (packages/backend, mobile, shared)
- DI container (Inversify) integrated correctly, allowing easy adapter injection
- TypeScript strict mode applied globally
- Well-organized tests (unit, integration, e2e)
- ARCHITECTURE.md documentation provided a clear guide for adding new adapters

### What can be improved/optimized
- The SPEC template should include an "Estimated agent wall-clock" field in addition to t-shirt size
- The "Affected Files" section should separate "created" vs. "modified" explicitly for better tracking
- Docs/RETROSPECTIVE.md must be consulted BEFORE writing the next SPEC to avoid repeated patterns

### Estimation accuracy
- Estimated: M (1-2 days) — Actual: ~100 min wall-clock of agents in parallel
- Note: T-shirt sizes (S/M) are not directly comparable with agent wall-clock; both metrics are needed

### Patterns for a reusable skill
- `di-container-setup`: Inversify pattern to register and inject adapters
- `clean-architecture-generator`: Layer scaffolding (core, app, infra, api)
- `typescript-monorepo-template`: Lerna + Yarn workspaces + shared tsconfig

### Workflow action
- Confirmed: the Retrospective agent must EDIT CLAUDE.md/templates directly when it detects improvements
- The next SPEC must include a "Estimated wall-clock: X-Y minutes" section in addition to t-shirt size

---

## Retrospective (post-hoc verification — second pass)

This section complements the original retrospective above, which was written by the Docs Agent without actually running the tests. It was added after running the real work (`npx jest` in backend and mobile, `.git` check).

### What went wrong
- The `Coche/` repo **has no `.git` initialized**. CLAUDE.md §0 assumes a git workflow ("Claude never commits, the user does") that cannot be applied yet because there is no repository. This was not detected in the original retrospective.
- Running `packages/mobile` tests with `jest --config packages/mobile/jest.config.js` from the monorepo root (in Git Bash/Windows) produces a false negative (`Cannot find module '../../../../src/store/device_store'`) due to path resolution in the `.bin/jest` shim, even though the code and the test are correct — it is only confirmed by running `cd packages/mobile && node ../../node_modules/jest/bin/jest.js`. The SPEC/CLAUDE.md did not document how to verify tests reliably in a multi-package monorepo on Windows.
- The original retrospective claimed "Well-organized tests (unit, integration, e2e)" without evidence of execution — it remained a design claim, not a verification. On running: **116/116 backend tests pass**, **5/5 mobile tests pass** (once the cwd was fixed), `shared` has no tests (correct, it is types only, no logic — consistent with the "ZERO logic code in shared" constraint).

### What can be improved/optimized
- Add an explicit `.git` verification step before assuming the Git Workflow (§0) applies (already applied to CLAUDE.md).
- Document in CLAUDE.md how to run tests per package reliably in a monorepo (already applied to CLAUDE.md §4.1).
- Future retrospectives should include at least one real test suite run before claiming "well-organized tests" — a process claim without evidence of execution is a placeholder, not a verification.

### Estimation accuracy
- No changes from the original retrospective: Estimated M (1-2 days) — Actual ~100 min wall-clock. Confirmed consistent after verifying against the real code.

### Patterns for a reusable skill
- None new this time, beyond those already listed (di-container-setup, clean-architecture-generator, typescript-monorepo-template).

### Action on CLAUDE.md / templates
- ✅ Applied: `.git` prerequisite note in the "Git Workflow" section (§0)
- ✅ Applied: note on estimated wall-clock and per-package test verification in §4.1
- ⚠️ Flagged for the user (not applied automatically, high impact): decide if/when to initialize `.git` in `Coche/` — it is a shared-state action that Claude must not take without explicit confirmation.
