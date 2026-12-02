> [!WARNING] DESACTUALIZADO (GLOBAL_STRATEGY v1.1, 2026-07-04): Fable NO se usa en el workflow — ni en subagentes ni en el orquestador. Architect = Opus 4.8. Cualquier mencion a "Fable -> Architect" mas abajo es historica; la regla vigente esta en E:\Code\.claude\GLOBAL_STRATEGY.md.

# Coche — Architecture Digest (Quick Reference)

**Stack**: TypeScript | Node.js + Express | React Native (Expo) | PostgreSQL + SQLite | UDS/CAN/BLE
**Arquitectura**: Clean Architecture + DDD + Monorepo (Lerna)

## 4-Layer Architecture

```
API Layer         (Express routes)          → Presentation
   ↓
Application Layer (Services, DTOs)          → Business Logic
   ↓
Core Layer        (Entities, Interfaces)    → Domain
   ↓
Infrastructure    (DB, BLE, UDS handlers)   → Adapters
```

## Project Structure

```
Coche/
├── packages/
│   ├── backend/   (Node.js + Express + TypeScript)
│   │   ├── core/          (Domain: entities, interfaces, exceptions)
│   │   ├── infrastructure/ (BLE, Serial, UDS, DB, ODX)
│   │   ├── application/    (Services, DTOs, mappers)
│   │   └── api/            (Routes, controllers, schemas)
│   │
│   ├── mobile/    (React Native + Expo)
│   │   ├── screens/        (DevicesScreen, SensorScreen, etc)
│   │   ├── components/     (BLE widget, Gauge, Alerts)
│   │   ├── services/       (BLE, API client, storage)
│   │   ├── store/          (Zustand: device, sensor, UI)
│   │   └── hooks/          (useConnection, useSensors)
│   │
│   └── shared/    (TypeScript types & DTOs)
│
├── specs/
│   ├── backlog/           (0004-0007)
│   ├── active/            (0003 — UDS Protocol)
│   └── completed/         (0001 Architecture, 0002 BLE)
│
└── docs/
    ├── ARCHITECTURE.md    (Full Clean Arch)
    ├── SKILLS.md          (Reusable patterns)
    ├── PROJECT_METADATA.json (Stats)
    └── QUICK_REFERENCE.md (Commands)
```

## SPEC Status

| # | Feature | State |
|---|---------|-------|
| 0001 | Architecture Foundation | ✅ Done |
| 0002 | BLE Device Discovery | ✅ Done |
| 0003 | UDS Protocol Handler | 🔄 Active |
| 0004 | Sensor Parser (ODX) | 📦 Backlog |
| 0005 | Device Management API | 📦 Backlog |
| 0006 | Real-time Dashboard | 📦 Backlog |
| 0007 | SQLite Sync | 📦 Backlog |

## Agents & Models

| Agent | Responsibility | Model | Tokens |
|-------|---|---|---|
| **Architect** | SOLID design, types, Clean Arch | Fable | ~57k |
| **Tests** | Jest TDD (red → green → refactor) | Sonnet | ~98k |
| **Dev** | Clean implementation | **Opus** | ~133k |
| **Review** | SOLID violations, type safety | Sonnet | ~84k |
| **Docs** | Docs, web, metadata | Haiku | ~78k |
| **Retrospective** | Process analysis, CLAUDE.md updates | Sonnet | ~82k |

**Total per SPEC M**: ~532k tokens

## Workflow (Spec-Driven)

```
1. Create SPEC (backlog/)
   ↓
2. Validate with /prompt-score (≥7/10)
   ↓
3. Move to active/
   ↓
4. /orchestrate-feature Coche 0003
   ├─ Architect (Fable) → design
   ├─ Tests (Sonnet) ──┐
   ├─ Dev (Opus) ──────┼─ Parallel
   └─ Review (Sonnet) ─┘
   ↓
5. Docs (Haiku) → SPEC to completed/
   ↓
6. Retrospective (Sonnet) → improve process
```

## SOLID Checklist (Review)

- [ ] **SRP**: Each class does ONE thing
- [ ] **OCP**: Extend without modifying
- [ ] **LSP**: Substitutable implementations
- [ ] **ISP**: Minimal interfaces
- [ ] **DI**: Inject, don't `new`

## Key Commands

```bash
# Tests
cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
cd packages/mobile  && ../../node_modules/.bin/jest.cmd --silent

# Dev server
cd packages/backend && npm run dev

# Build mobile
cd packages/mobile && npm run build

# Type check
npm run type-check
```

## BLE Configuration (Vgate iCar Pro)

```typescript
// Service UUID: 6E400001-B5A3-F393-E0A9-E50E24DCCA9E
// RX: 6E400002-... (write to device)
// TX: 6E400003-... (read from device)

// Timeout: 10s
// Max retry: 2
// RSSI filter: -90 dBm
```

## OBD II Protocol Layers

```
Protocol: UDS (ISO 14229)
├── Session Control (10 03 = tester present)
├── Read Data By ID (22 xx xx = read sensor)
└── Session Close (10 01 = exit tester)

CAN Messages (if applicable)
├── Arbitration ID: varies by OEM
├── Data Length: 8 bytes
└── Timeout: 1000ms

ODX Translation
├── LINEAR: value = byte × scale + offset
├── BITFIELD: extract specific bits
└── LOOKUP: value → string mapping
```

## Performance Targets

- **BLE Scan**: < 30 seconds
- **Sensor Read**: < 1 second (1000ms timeout + retries)
- **UDS Round-trip**: < 500ms
- **Dashboard Refresh**: 500ms
- **Mobile App Startup**: < 3 seconds

## Compliance Notes

- CE 561/2006 = EU truck/bus regulations (not applicable to OBD II diagnostics directly)
- ISO 14229 (UDS) = international standard for vehicle diagnostics
- VAG proprietary DIDs = vendor-specific data IDs (Seat Ibiza MQB A0)

## Memory System (Knowledge Persistence)

```
.claude/memory/
├── MEMORY.md (index)
├── project_status.md (current state)
├── patterns_learned_coche.md (what works)
└── feedback_orchestration_preferences.md (preferences)
```

Use before each session to preserve context.

---

**Generated**: 2026-07-03 | **Version**: 1.0 (FASE 1)
