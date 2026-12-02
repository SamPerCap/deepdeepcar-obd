# SPEC 0043: Expand OBD-II Catalog Phase 4 — Auxiliaries & Specialists

## Objective

Add 16 auxiliary and specialized PIDs to the catalog to reach ~95% SAE J1979 coverage — growing from 54 to 70 total PIDs. This phase covers categories of low diagnostic priority but complete in scope: specialist fuel, advanced control, cycles/time, and vapor/distance.

## Problem/Context

Phases 1-3 completed 54 PIDs (~90% critical coverage):
- Phase 1: Fuel + Pressure (7 PIDs)
- Phase 2: O2 Sensors + AFR (16 PIDs)
- Phase 3: Catalyst + Monitoring (12 PIDs)

**20+ specialized PIDs** remain unimplemented that complete the standard SAE J1979 coverage. Although they are low priority (rarely used in routine diagnostics), they enable research, development, and full standard compliance.

## Functional Requirements

- [x] RF1: PID 0x47 (Injection Pressure) — 2 bytes, 0-4095.94 kPa
- [x] RF2: PID 0x51 (Fuel Type) — 1 byte enum
- [x] RF3: PID 0x12 (Freezeframe Data) — 1 byte flag
- [x] RF4: PID 0x1D (Monitor Enable) — 1 byte bitmap
- [x] RF5: PID 0x1E (Monitor Test Status) — 1 byte bitmap
- [x] RF6: PID 0x4D (Engine Run Time) — 2 bytes, 0-65535 s
- [x] RF7: PID 0x4E (Aux Heater Time) — 2 bytes, 0-65535 s
- [x] RF8: PID 0x57 (Engine Load Cycle) — 1 byte, 0-100%
- [x] RF9: PID 0x58 (Aux System Load) — 1 byte, 0-100%
- [x] RF10: PID 0x31 (Distance DTCs Cleared) — 2 bytes, 0-65535 km
- [x] RF11: PID 0x32 (Evap Vapor Pressure) — 2 bytes, -8192 to +8191.75 Pa
- [x] RF12: PID 0x45 (Relative O2 Sensor) — 1 byte, 0-100%
- [x] RF13: PID 0x43 (Absolute Pressure Intake) — 2 bytes, 0-655.35 kPa
- [x] RF14: PID 0x44 (Commanded EGR) — 1 byte, 0-100%
- [x] RF15: PID 0x4A (Commanded Vapor) — 1 byte, 0-100%
- [x] RF16: PID 0x48 (Fuel Pressure Control) — 1 byte, 0-100%

## Non-Functional Requirements

- RNF1: Valid JSON after adding 16 PIDs
- RNF2: SAE J1979 formulas verified
- RNF3: No changes in `sensor_catalog_loader.ts`
- RNF4: Catalog 54 → 70 PIDs, coverage 90% → 95%

## Acceptance Criteria

- [x] CA1: Valid JSON after adding 16 PIDs
- [x] CA2: Each PID parseable by the existing parser
- [x] CA3: Formulas verified against SAE J1979
- [x] CA4: Unit tests for 16 PIDs
- [x] CA5: docs/index.html updated (70 PIDs, 95% coverage)
- [x] CA6: SPEC 0043 moved to completed/
- [x] CA7: No duplicates with Phases 1-3
- [x] CA8: Commit includes catalog + tests + docs
- [x] CA9: Phase 4 completed, ~95% goal reached

## Affected Files

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← 70 PIDs, 95% coverage
└── MISSING_PIDS.md                    ← Phase 4 completed
```

## Decoding Formulas (SAE J1979)

### Specialist Fuel
- **0x47**: `val_uint16 × 0.0625 kPa` (0-4095.94 kPa)
- **0x51**: Enum (0=Gasoline, 1=Diesel, 2=Hybrid, etc.)

### Advanced Control
- **0x12**: Identity (0-255)
- **0x1D-0x1E**: 8-bit bitmap (0-255)

### Cycles & Time
- **0x4D-0x4E**: Identity (0-65535 seconds)
- **0x57-0x58**: `val × 100/255 %` (0-100%)

### Vapor & Distance
- **0x31**: Identity (0-65535 km)
- **0x32**: `val × 0.25 - 8192 Pa` (div=4) (-8192 to +8191.75 Pa)
- **0x45**: `val × 100/255 %` (0-100%)

### Advanced Commands
- **0x43**: `val × 0.01 kPa` (0-655.35 kPa)
- **0x44, 0x4A, 0x48**: `val × 100/255 %` (0-100%)

## Stack & Technology

- Language: TypeScript
- Format: JSON (static)
- Decoding: ODXTranslator + BYTES_LINEAR
- Testing: Jest
- Parser: `sensor_catalog_loader.ts` (unchanged)

## Estimated Effort

- **T-shirt**: M (16 PIDs)
- **Wall-clock**: ~65 min in parallel (Architect 5m, Tests 25m, Dev 20m, Review 10m, Docs 5m)

## Scope Reconciliation

**Phase 4 (this SPEC)**: 16 auxiliary PIDs
**Final catalog**: 54 → 70 PIDs, SAE J1979 coverage 90% → 95%
**Note**: Non-standard proprietary PIDs are excluded

---

**Status**: Ready for orchestration  
**Next**: `/orchestrate-feature DeepDeepCar 0043`
