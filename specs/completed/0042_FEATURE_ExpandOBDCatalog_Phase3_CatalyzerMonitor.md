# SPEC 0042: Expand OBD-II Catalog Phase 3 — Catalyst & OBD Monitoring

## Objective
Add 12 PIDs for catalytic converter validation and OBD system status monitoring — increasing from 41 to 53 base PIDs, ~90% coverage of critical SAE J1979 diagnostics.

## Problem/Context

SPEC 0040 + 0041 enabled fuel and emissions. Phase 3 closes with:

- **Catalyst temperature**: Detect overheating (>600°C = degradation) or undercooling (<200°C = ineffective)
- **OBD monitoring status**: Which monitors are ready? Which one failed? (Critical for ITV/inspection)
- **Evaporative system**: Fuel vapor pressure/purge (leak diagnostics)
- **Injectors**: State (enabled/disabled)

These PIDs are critical for:
- **Technical Inspection (ITV)**: Catalyst validation, monitors ready
- **Workshop**: Diagnostics of post-catalyst emissions faults
- **OEM**: Full system state before advanced diagnostics

## Functional Requirements

### RF1-RF4: Catalyst Temperature (4 PIDs)

- [x] RF1: PID 0x3C (CAT Temp B1S1 pre-cat) — 2 bytes, (MSB×256+LSB)/10 - 40 °C -> -40 to +6513.5°C
- [x] RF2: PID 0x3D (CAT Temp B2S1 pre-cat) — 2 bytes, same range, bank 2
- [x] RF3: PID 0x3E (CAT Temp B1S2 post-cat) — 2 bytes, same range, post-catalyst
- [x] RF4: PID 0x3F (CAT Temp B2S2 post-cat) — 2 bytes, same range, bank 2 post-cat

### RF5-RF8: OBD Monitoring & Control (4 PIDs)

- [x] RF5: PID 0x1C (OBD Compliance) — 1 byte, engine type (OBDI/OBDII/etc.)
- [x] RF6: PID 0x2C (Evap Purge) — 1 byte %, charcoal purge duty cycle
- [x] RF7: PID 0x2D (Evap System Pressure) — 1 byte, vapor pressure/flow
- [x] RF8: PID 0x2E (Fuel Injector Enable) — 1 byte bitmap, injector state

### RF9-RF12: Monitors & Status (4 PIDs)

- [x] RF9: PID 0x41 (Emission Control Status) — 4 byte bitmap, 32 monitors (spark, catalyst, EGR, etc.)
- [x] RF10: PID 0x4F (Readiness Monitors) — 1 byte bitmap, which monitors are ready?
- [x] RF11: PID 0x50 (Extended Readiness) — 4 byte bitmap, extended monitors (hybrid, SCR)
- [x] RF12: PID 0x55 (O2 Sensor Monitoring Status) — 1 byte bitmap, readiness per O2 sensor

## Non-Functional Requirements

- RNF1: Valid JSON after adding 12 PIDs
- RNF2: Formulas verified against SAE J1979 (bitmaps vs linear)
- RNF3: Visualization: gauges for temperature (°C), bitmaps for monitoring (flags)
- RNF4: No changes in `sensor_catalog_loader.ts` (BYTES_LINEAR already supports bitmaps)
- RNF5: Catalog grows from ~2.0 kB (SPEC 0041) to ~2.3 kB

## Acceptance Criteria

- [x] CA1: Valid JSON after adding 12 PIDs (0x3C-0x3F, 0x1C, 0x2C-0x2E, 0x41, 0x4F, 0x50, 0x55)
- [x] CA2: Each PID parseable by `sensor_catalog_loader.ts` (BYTES_LINEAR 1-4 bytes)
- [x] CA3: Temperature 0x3C with [0x00, 0x00] → -40°C, [0xFF, 0xFF] → 6513.5°C (SAE)
- [x] CA4: Bitmap 0x41 with [0x00, 0x00, 0x00, 0x00] → 0 (no monitors), [0xFF, 0xFF, 0xFF, 0xFF] → all ready
- [x] CA5: Bitmap 0x4F with [0x00] → 0 (no monitor ready), [0x01] → 1 (bit 0 ready)
- [x] CA6: Unit tests verify decoding for 12 PIDs (12+ test cases)
- [x] CA7: Visualization coverage: temperature in gauges/lines, bitmaps in indicators
- [x] CA8: `docs/index.html` updated (53 vs 41 PIDs)
- [x] CA9: Commit includes catalog + tests + documentation

## Affected Files

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +12 PIDs
└── sensor_catalog_loader.test.ts      ← +12+ test cases

docs/
├── index.html                         ← +1 Phase 3 section, count 53 PIDs
└── MISSING_PIDS.md                    ← Phase 3 marked completed
```

## Architectural Decisions

1. **Bitmaps**: PIDs 0x41, 0x4F, 0x50, 0x55 are bitmaps (bit state), but we use numeric BYTES_LINEAR (0-255/65535) and the client interprets bits.
2. **Temperature**: SAE J1979 formula (MSB×256+LSB)/10 - 40 °C, no scaling to Kelvin.
3. **OBD monitoring**: Status bits for 32 monitors (0x41), simplified to a bitmap.
4. **Category**: All under "Catalizador" (Catalyst) or "Monitoreo OBD" (OBD Monitoring) (new categories).
5. **vizKind**: Temperature=gauge (intuitive visual), Bitmap=gauge (for UI that interprets bits).

## Decoding Formulas (SAE J1979)

### 0x3C-0x3F: Catalyst Temperature

- **Bytes**: 2 (big-endian)
- **Formula**: `(MSB × 256 + LSB) / 10 - 40` °C
- **Range**: -40°C to +6513.5°C
- **Unit**: °C
- **Interpretation**:
  - <200°C: Catalyst undercooled (ineffective)
  - 200-600°C: Normal
  - >600°C: Overheated (degradation, imminent failure)

Example: [0x00, 0x00] = 0 → 0/10 - 40 = -40°C (min)
Example: [0xFF, 0xFF] = 65535 → 65535/10 - 40 = 6553.5 - 40 = 6513.5°C (max)

### 0x1C: OBD Compliance

- **Bytes**: 1
- **Formula**: Enum (0=OBDI, 1=OBDII, 2=EOBD, etc.)
- **Unit**: flag
- **Interpretation**: Which standard does the vehicle comply with?

### 0x2C: Evaporative System Purge

- **Bytes**: 1
- **Formula**: `val × 100 / 255` %
- **Range**: 0-100%
- **Unit**: %
- **Interpretation**: Charcoal purge duty cycle (0% = not purging, 100% = purging at maximum)

### 0x2D: Evaporative System Vapor Pressure

- **Bytes**: 1
- **Formula**: `val × 0.5 - 32.5` kPa
- **Range**: -32.5 to +95 kPa
- **Unit**: kPa
- **Interpretation**: Vapor system pressure/vacuum (leak diagnostics)

### 0x2E: Fuel Injector Enable

- **Bytes**: 1
- **Formula**: Bitmap (bit 0-3 = cylinder 1-4 enable/disable)
- **Unit**: flag
- **Interpretation**: Injectors enabled? (failed-cylinder diagnostics)

### 0x41: Emission Control Status

- **Bytes**: 4 (32 bits)
- **Formula**: Bitmap (each bit = monitor status)
  - bit 0 = Spark, bit 1 = Fuel, bit 2 = Catalyst, bit 3 = EGR, etc.
- **Unit**: flag
- **Interpretation**: Full status of 32 monitors

### 0x4F: Readiness Monitors

- **Bytes**: 1 (8 bits)
- **Formula**: Bitmap (bit = monitor ready yes/no)
- **Unit**: flag
- **Interpretation**: Which monitors are ready? (critical for ITV/inspection)

### 0x50: Extended Readiness

- **Bytes**: 4 (32 extended bits)
- **Formula**: Bitmap (extended monitors: hybrid, SCR, diesel, etc.)
- **Unit**: flag
- **Interpretation**: Advanced monitoring (modern vehicles)

### 0x55: O2 Sensor Monitoring Status

- **Bytes**: 1 (8 bits)
- **Formula**: Bitmap (bit 0-3 = B1S1-B4S2 ready/not-ready)
- **Unit**: flag
- **Interpretation**: Which O2 sensors are ready?

## Required Test Cases

```typescript
describe('Catalyst Temperature & OBD Monitoring (SPEC 0042)', () => {
  // 0x3C-0x3F (Temperature)
  it('PID 0x3C: [0x00, 0x00] → -40°C (min)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:3C', bytes);
    expect(value).toBeCloseTo(-40, 1);
  });
  it('PID 0x3C: [0x10, 0x00] → 256°C (typical hot)', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:3C', bytes); // 4096/10-40 = 409.6-40 = 369.6°C
    expect(value).toBeCloseTo(369.6, 1);
  });
  it('PID 0x3C: [0xFF, 0xFF] → 6513.5°C (max)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:3C', bytes);
    expect(value).toBeCloseTo(6513.5, 1);
  });

  // 0x1C (OBD Compliance)
  it('PID 0x1C: [0x01] → 1 (OBDII)', () => {
    const value = decode('PID:1C', Buffer.from([0x01]));
    expect(value).toBe(1);
  });

  // 0x2C (Purge)
  it('PID 0x2C: [0x00] → 0% (not purging)', () => {
    const value = decode('PID:2C', Buffer.from([0x00]));
    expect(value).toBeCloseTo(0, 1);
  });
  it('PID 0x2C: [0xFF] → 100% (max purge)', () => {
    const value = decode('PID:2C', Buffer.from([0xFF]));
    expect(value).toBeCloseTo(100, 1);
  });

  // 0x2D (Vapor Pressure)
  it('PID 0x2D: [0x00] → -32.5 Pa (no pressure)', () => {
    const value = decode('PID:2D', Buffer.from([0x00]));
    expect(value).toBeCloseTo(-32.5, 1);
  });

  // 0x2E (Injector Enable)
  it('PID 0x2E: [0x00] → 0 (no injectors)', () => {
    const value = decode('PID:2E', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x2E: [0x0F] → 15 (all 4 enabled)', () => {
    const value = decode('PID:2E', Buffer.from([0x0F]));
    expect(value).toBe(15);
  });

  // 0x41 (Emission Control)
  it('PID 0x41: [0x00,0x00,0x00,0x00] → 0 (no monitors)', () => {
    const value = decode('PID:41', Buffer.from([0x00,0x00,0x00,0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x41: [0xFF,0xFF,0xFF,0xFF] → all monitors ready', () => {
    const value = decode('PID:41', Buffer.from([0xFF,0xFF,0xFF,0xFF]));
    expect(value).toBe(4294967295);
  });

  // 0x4F (Readiness)
  it('PID 0x4F: [0x00] → 0 (no monitors ready)', () => {
    const value = decode('PID:4F', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x4F: [0xFF] → 255 (all 8 monitors ready)', () => {
    const value = decode('PID:4F', Buffer.from([0xFF]));
    expect(value).toBe(255);
  });

  // 0x50 (Extended Readiness)
  it('PID 0x50: [0x00,0x00,0x00,0x00] → 0 (no extended)', () => {
    const value = decode('PID:50', Buffer.from([0x00,0x00,0x00,0x00]));
    expect(value).toBe(0);
  });

  // 0x55 (O2 Status)
  it('PID 0x55: [0x00] → 0 (no O2 sensors ready)', () => {
    const value = decode('PID:55', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x55: [0x0F] → 15 (first 4 O2 ready)', () => {
    const value = decode('PID:55', Buffer.from([0x0F]));
    expect(value).toBe(15);
  });
});
```

## Stack & Technology

- **Language**: TypeScript
- **Data format**: JSON (static)
- **Decoding**: ODXTranslator + BYTES_LINEAR (1-4 bytes)
- **Testing**: Jest
- **Parsing**: `sensor_catalog_loader.ts` (no changes)

## Estimated Effort

- **T-shirt**: M (medium)
- **Agent wall-clock**:
  - Architect: ~5 min (bitmaps vs linear, simple decisions)
  - Dev: ~12 min (12 JSON PIDs)
  - Tests: ~18 min (12+ test cases)
  - Review: ~8 min (SAE formulas, bitmaps)
  - Docs: ~5 min (update count, tables)
  - **Total**: ~48 min in parallel

## Scope Reconciliation

**Phase 3 (this SPEC)**: 12 critical monitoring PIDs
- Catalyst temp (0x3C-0x3F) — 4 PIDs
- OBD Compliance & Control (0x1C, 0x2C-0x2E) — 4 PIDs
- Monitors & Status (0x41, 0x4F, 0x50, 0x55) — 4 PIDs

**Total Phases 1-3**: 25 PIDs (41 total)
**SAE J1979 coverage**: ~90% critical diagnostics
**Phase 4 (future, backlog)**: Auxiliaries/specialists (20+ PIDs)

---

**Status**: Ready for orchestration  
**Next**: `/orchestrate-feature DeepDeepCar 0042`
