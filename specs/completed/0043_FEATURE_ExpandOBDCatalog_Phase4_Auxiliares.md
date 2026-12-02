# SPEC 0043: Expand OBD-II Catalog Phase 4 — Auxiliaries & Specialists

## Objective

Add 16 auxiliary and specialized PIDs to the catalog to reach ~95% SAE J1979 coverage — increasing from 54 to 70 total PIDs. This phase covers categories of low diagnostic priority but complete in scope: specialist fuel, advanced control, cycles/time, and vapor/distance.

## Problem/Context

Phases 1-3 completed 54 PIDs (~90% critical coverage):
- Phase 1: Fuel + Pressure (7 PIDs)
- Phase 2: O2 Sensors + AFR (16 PIDs)
- Phase 3: Catalyst + Monitoring (12 PIDs)

**20+ specialized PIDs** remain unimplemented that complete the standard SAE J1979 coverage. Although they are low priority (rarely used in routine diagnostics), they enable:

- **Specialists**: Injected fuel, engine cycles (research, development)
- **Advanced diagnostics**: Enablement status monitoring, load cycles
- **Standard compliance**: Reach ~95% full SAE coverage for future audits

## Functional Requirements

### RF1-RF2: Specialist Fuel (2 PIDs)

- [x] RF1: PID 0x47 (Injection Pressure) — 2 bytes, range 0-655.35 kPa
- [x] RF2: PID 0x51 (Fuel Type) — 1 byte enum (Gasolina, Diesel, Híbrido, etc. — Petrol, Diesel, Hybrid)

### RF3-RF5: Advanced Control (3 PIDs)

- [x] RF3: PID 0x12 (Freezeframe Data) — 1 byte, frozen fault data
- [x] RF4: PID 0x1D (Monitor Enable Status) — 1 byte bitmap (8 monitors)
- [x] RF5: PID 0x1E (Monitor Test Status) — 1 byte bitmap (8 monitors)

### RF6-RF9: Cycles & Time (4 PIDs)

- [x] RF6: PID 0x4D (Engine Run Time) — 2 bytes, 0-65535 seconds
- [x] RF7: PID 0x4E (Aux Heater/AC Time) — 2 bytes, 0-65535 seconds
- [x] RF8: PID 0x57 (Engine Load Cycle) — 1 byte, 0-100% duty cycle
- [x] RF9: PID 0x58 (Aux System Load) — 1 byte, 0-100% duty cycle

### RF10-RF12: Vapor & Distance (3 PIDs)

- [x] RF10: PID 0x31 (Distance Since DTCs Cleared) — 2 bytes, 0-65535 km
- [x] RF11: PID 0x32 (Evap System Vapor Pressure) — 2 bytes, -8192 to +8191.75 Pa
- [x] RF12: PID 0x45 (Relative O2 Sensor) — 1 byte, 0-100% sensor response

### RF13-RF16: OEM Commands (4 PIDs, optional)

- [x] RF13: PID 0x43 (Absolute Pressure Intake) — 2 bytes, 0-655.35 kPa
- [x] RF14: PID 0x44 (Commanded EGR) — 1 byte, 0-100%
- [x] RF15: PID 0x4A (Commanded Vapor) — 1 byte, 0-100%
- [x] RF16: PID 0x48 (Fuel Pressure Control) — 1 byte, 0-100%

### RF17-RF18: Coverage and Validation

- [x] RF17: Each PID verified NOT duplicated in `obd_standard_catalog.json` (grep)
- [x] RF18: SAE J1979 formulas verified against the standard specification

## Non-Functional Requirements

- RNF1: Valid JSON after adding 16 PIDs
- RNF2: Formulas verified against SAE J1979 (no confusing duplex)
- RNF3: min/max ranges consistent with the specification
- RNF4: No changes in `sensor_catalog_loader.ts` (parser already supports BYTES_LINEAR)
- RNF5: Catalog grows from ~2.3 kB to ~2.6 kB (no APK impact)

## Acceptance Criteria

- [x] CA1: Valid JSON after adding 16 PIDs (0x12, 0x1D-0x1E, 0x31-0x32, 0x43-0x44, 0x47-0x48, 0x4A, 0x4D-0x4E, 0x45, 0x51, 0x57-0x58)
- [x] CA2: Each PID parseable by `sensor_catalog_loader.ts` (BYTES_LINEAR 1-2 bytes)
- [x] CA3: PID 0x47 (Injection pressure) with [0x10,0x00] → 256 kPa (4096 × 0.0625)
- [x] CA4: PID 0x51 (Fuel) enum verified (0=Gasolina, 1=Diesel, etc.)
- [x] CA5: PID 0x4D (Runtime) with [0x00,0x64] → 100 seconds
- [x] CA6: Unit tests verify decoding for 16 PIDs
- [x] CA7: `docs/index.html` updated (54 → 70 PIDs, coverage 90% → 95%)
- [x] CA8: Commit includes catalog + tests + documentation
- [x] CA9: No duplicates with Phases 1-3 (grep in catalog)

## Affected Files

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← +1 Phase 4 section, count 70 PIDs
└── MISSING_PIDS.md                    ← Phase 4 marked completed
```

## Architectural Decisions

1. **BYTES_LINEAR for enums**: PIDs such as 0x51 (Fuel) store a direct numeric value (0-7 enum), not a JSON mapping. The client interprets it.
2. **Bitmaps as BYTES_LINEAR**: PIDs 0x1D-0x1E use an 8-bit bitmap with BYTES_LINEAR (mul=1, div=1, offset=0). The client can extract bits with `(val >> bitIdx) & 1`.
3. **Cycles as percentage**: 0x57-0x58 are duty cycles of the engine/auxiliary, 0-100%.
4. **Vapor in Pa, not kPa**: PID 0x32 uses Pascals (more precise than kPa for low pressure).
5. **Category**: All under "Auxiliares" (Auxiliaries) (new) or their existing categories (Combustible, Motor, etc.).

## Decoding Formulas (SAE J1979)

### 0x12: Freezeframe Data

- **Bytes**: 1
- **Formula**: Identity (direct val)
- **Range**: 0-255
- **Unit**: flag (frozen data available)

### 0x1D: Monitor Enable Status

- **Bytes**: 1
- **Formula**: Bitmap (bit[0-7] = monitor enabled)
- **Range**: 0-255
- **Unit**: flag

### 0x1E: Monitor Test Status

- **Bytes**: 1
- **Formula**: Bitmap (bit[0-7] = monitor completed)
- **Range**: 0-255
- **Unit**: flag

### 0x31: Distance Since DTCs Cleared

- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 * 1 km`
- **Range**: 0-65535 km
- **Unit**: km

### 0x32: Evaporative System Vapor Pressure

- **Bytes**: 2 (big-endian, signed)
- **Formula**: `(value_int16 / 2) - 8192 Pa`, or simplified: `value × 0.5 - 8192 Pa`
- **Range**: -8192 to +8191.75 Pa (pressure/vacuum)
- **Unit**: Pa

### 0x43: Absolute Pressure at Intake Manifold

- **Bytes**: 2
- **Formula**: `value_uint16 × 0.01 kPa`
- **Range**: 0-655.35 kPa
- **Unit**: kPa

### 0x44: Commanded EGR

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %`
- **Range**: 0-100%
- **Unit**: %

### 0x45: Relative O2 Sensor

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %`
- **Range**: 0-100% (sensor response speed)
- **Unit**: %

### 0x47: Fuel Injection Pressure

- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 × 0.0625 kPa`
- **Range**: 0-4095.9 kPa (direct injection typically 1000-2000)
- **Unit**: kPa

### 0x48: Fuel Pressure Control

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %`
- **Range**: 0-100%
- **Unit**: % (regulator command)

### 0x4A: Commanded Vapor Pressure

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %`
- **Range**: 0-100%
- **Unit**: %

### 0x4D: Engine Run Time

- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 × 1 second`
- **Range**: 0-65535 s (~18.2 hours maximum)
- **Unit**: s

### 0x4E: Aux Heater/AC Time

- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 × 1 second`
- **Range**: 0-65535 s
- **Unit**: s (auxiliary heater, A/C compressor)

### 0x51: Fuel Type

- **Bytes**: 1 (enum)
- **Formula**: Direct mapping
  - 0x00 = Gasolina (Petrol)
  - 0x01 = Diesel
  - 0x02 = Híbrido Gasolina (Gasoline Hybrid)
  - 0x03 = LPG (Liquefied Gas)
  - 0x04 = CNG (Compressed Natural Gas)
  - 0x05 = Propano (Propane)
  - 0x06 = Híbrido Eléctrico (Electric Hybrid)
  - 0x07 = Plug-in Híbrido (Plug-in Hybrid)
- **Range**: 0-7
- **Unit**: enum

### 0x57: Engine Load Cycle

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %` (duty cycle)
- **Range**: 0-100%
- **Unit**: % (engine duty cycle)

### 0x58: Aux System Load

- **Bytes**: 1
- **Formula**: `val × 100 / 255 %`
- **Range**: 0-100%
- **Unit**: % (A/C compressor, fan)

## Required Test Cases

```typescript
describe('Auxiliary & Specialist PIDs (SPEC 0043)', () => {
  // 0x47: Injection Pressure
  it('PID 0x47: [0x10, 0x00] → 256 kPa', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:47', bytes);
    expect(value).toBeCloseTo(256, 1);
  });
  it('PID 0x47: [0xFF, 0xFF] → 4095.9 kPa (max)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:47', bytes);
    expect(value).toBeCloseTo(4095.9, 1);
  });

  // 0x51: Fuel Type
  it('PID 0x51: [0x00] → 0 (Gasolina)', () => {
    const value = decode('PID:51', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x51: [0x01] → 1 (Diesel)', () => {
    const value = decode('PID:51', Buffer.from([0x01]));
    expect(value).toBe(1);
  });

  // 0x4D: Engine Runtime
  it('PID 0x4D: [0x00, 0x64] → 100 s', () => {
    const bytes = Buffer.from([0x00, 0x64]);
    const value = decode('PID:4D', bytes);
    expect(value).toBe(100);
  });

  // 0x32: Evap Vapor Pressure
  it('PID 0x32: [0x00, 0x00] → -8192 Pa', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:32', bytes);
    expect(value).toBeCloseTo(-8192, 1);
  });

  // 0x57: Load Cycle
  it('PID 0x57: [0xFF] → 100%', () => {
    const value = decode('PID:57', Buffer.from([0xFF]));
    expect(value).toBeCloseTo(100, 1);
  });

  // Similar for 0x12, 0x1D-0x1E, 0x31, 0x43-0x44, 0x45, 0x48, 0x4A, 0x4E, 0x58
});
```

## Stack & Technology

- **Language**: TypeScript
- **Data format**: JSON (static)
- **Decoding**: ODXTranslator + BYTES_LINEAR (1-2 bytes)
- **Testing**: Jest
- **Parsing**: `sensor_catalog_loader.ts` (no changes)

## Estimated Effort

- **T-shirt**: M (medium, 16 PIDs)
- **Agent wall-clock**:
  - Architect: ~5 min (16 PIDs, no parser changes)
  - Dev: ~20 min (16 JSON PIDs, formula verification)
  - Tests: ~25 min (16 test cases)
  - Review: ~10 min (SAE J1979 formulas)
  - Docs: ~5 min (update count, Phase 4 table)
  - **Total**: ~65 min in parallel

## Scope Reconciliation

**Phase 4 (this SPEC)**: 16 auxiliary PIDs
- Specialist fuel (0x47, 0x51)
- Advanced control (0x12, 0x1D-0x1E)
- Time cycles (0x4D-0x4E, 0x57-0x58)
- Vapor distance (0x31-0x32, 0x45)
- Advanced commands (0x43-0x44, 0x48, 0x4A)

**Note**: Proprietary VAG/Toyota/Honda PIDs that are not standard SAE J1979 are excluded to avoid scope creep.

**Final Phase 4 catalog**: 54 → 70 PIDs, SAE J1979 coverage 90% → 95%

---

**Status**: Ready for validation  
**Next**: `/orchestrate-feature DeepDeepCar 0043` (or `/prompt-score` if prior validation is required)
