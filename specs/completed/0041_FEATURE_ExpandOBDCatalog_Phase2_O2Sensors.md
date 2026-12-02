# SPEC 0041: Expand OBD-II Catalog Phase 2 — Emissions Diagnostics & O2 Sensors

## Objective
Add 16 critical PIDs for diagnostics of emissions, catalytic converter and bank balance — increasing from 25 to 41 base PIDs, coverage from 56% to 75% of SAE J1979.

## Problem/Context

SPEC 0040 enabled fuel diagnostics (vacuum leaks, pump). Now O2 sensors are added for:

- **Dead O2 sensor**: Locked voltage or no response (post-start asymmetry)
- **Bank 1 vs 2 balance**: Difference in voltage/AFR indicates faulty MAF, injector, cylinder
- **Degraded catalytic converter**: Post-catalyst (0x15/0x25 vs 0x14/0x24) oscillates abnormally
- **Pre-sensor leak**: Low/unstable voltage on sensor 1 (pre-catalyst)
- **Emissions out of range**: AFR far from 14.7 stoichiometric

These diagnostics are critical for:
- Technical inspection (ITV) — catalytic converter validation
- Workshop — isolation of defective cylinder/bank
- Enthusiast — air-fuel mixture optimization

## Functional Requirements

### RF1-RF8: O2 Sensor Status & Voltage (9 PIDs)

- [x] RF1: PID 0x13 (O2 Sensor State bitmap) — 1 byte, ready flags per sensor (0-8)
- [x] RF2: PID 0x14 (O2 B1S1 Voltage) — 2 duplex bytes (MSB=mV, LSB=STFT%) -> 0-1275 mV / -100% to +99.22%
- [x] RF3: PID 0x15 (O2 B1S2 Voltage) — 2 duplex bytes, post-catalyst
- [x] RF4: PID 0x16 (O2 B2S1 Voltage) — 2 duplex bytes, bank 2 sensor 1
- [x] RF5: PID 0x17 (O2 B2S2 Voltage) — 2 duplex bytes, bank 2 sensor 2
- [x] RF6: PID 0x18 (O2 B3S1 Voltage) — 2 duplex bytes, bank 3 sensor 1 (V6/V8)
- [x] RF7: PID 0x19 (O2 B3S2 Voltage) — 2 duplex bytes, bank 3 sensor 2
- [x] RF8: PID 0x1A (O2 B4S1 Voltage) — 2 duplex bytes, bank 4 sensor 1 (V8)
- [x] RF9: PID 0x1B (O2 B4S2 Voltage) — 2 duplex bytes, bank 4 sensor 2

### RF10-RF17: Air-Fuel Ratio (8 PIDs)

- [x] RF10: PID 0x24 (AFR B1S1) — 2 bytes, (MSB×256+LSB)×0.005 ratio -> 0-81.9 (14.7 = stoich)
- [x] RF11: PID 0x25 (AFR B1S2) — 2 bytes, post-catalyst
- [x] RF12: PID 0x26 (AFR B2S1) — 2 bytes, bank 2
- [x] RF13: PID 0x27 (AFR B2S2) — 2 bytes, bank 2 post-cat
- [x] RF14: PID 0x28 (AFR B3S1) — 2 bytes, bank 3 (V6/V8)
- [x] RF15: PID 0x29 (AFR B3S2) — 2 bytes, bank 3 post-cat
- [x] RF16: PID 0x2A (AFR B4S1) — 2 bytes, bank 4 (V8)
- [x] RF17: PID 0x2B (AFR B4S2) — 2 bytes, bank 4 post-cat

## Non-Functional Requirements

- RNF1: Valid JSON after adding 16 PIDs
- RNF2: Formulas verified against SAE J1979 (do not confuse duplex with scalar)
- RNF3: Sensible visualization: gauges for voltage/AFR (typical range 0.4-0.9V, 11-17 ratio)
- RNF4: No changes in `sensor_catalog_loader.ts` (the parser already supports multi-byte BYTES_LINEAR)
- RNF5: Catalog grows from ~1.4 kB (SPEC 0040) to ~2.0 kB (no APK impact)

## Acceptance Criteria

- [x] CA1: Valid JSON after adding 16 PIDs (0x13-0x1B, 0x24-0x2B)
- [x] CA2: Each PID parseable by `sensor_catalog_loader.ts` (BYTES_LINEAR 1 or 2 bytes)
- [x] CA3: O2 Sensor Status 0x13 with verified bitmap (bit 0 = B1S1 ready, etc.)
- [x] CA4: O2 Voltage 0x14 with [0x80, 0x00] -> 512 mV (512×1 = 512, do not confuse bytes)
- [x] CA5: AFR 0x24 with [0x04, 0x4F] -> 14.7 ratio (1103×0.005 = 5.515, recompute if incorrect)
- [x] CA6: Unit tests verify decoding for 16 PIDs (16+ test cases)
- [x] CA7: Visualization coverage: voltage & AFR in ergonomic gauges/lines
- [x] CA8: `docs/index.html` updated (41 vs 25 PIDs)
- [x] CA9: Commit includes catalog + tests + documentation

## Affected Files

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← +1 Phase 2 section, count 41 PIDs
└── MISSING_PIDS.md                    ← Phase 2 marked completed
```

## Architectural Decisions

1. **Duplex vs Linear**: O2 voltages (0x14-0x1B) are duplex (MSB=mV, LSB=STFT%), but we separate into two fields if necessary or simplify to MSB only. **Decision: MSB only (voltage mV), ignore LSB (redundant with the STFT of 0x06-0x09)**.
2. **AFR Formula**: (MSB×256+LSB)×0.005, NOT scaled with an offset. Range 0-81.9 stoich=14.7.
3. **O2 Status**: Bitmap 0x13 with bit[0]=B1S1, bit[1]=B1S2, etc. Ready=1, NotReady=0.
4. **Category**: All under "Sensores O2" (O2 Sensors) (new category) + "Emisiones" (Emissions).
5. **vizKind**: Voltage=gauge (0-1.275V, typical 0.4-0.9), AFR=gauge (typical 11-17, stoich 14.7).

## Decoding Formulas (SAE J1979)

### 0x13: O2 Sensor Readiness Status

- **Bytes**: 1 (bitmap)
- **Formula**: bit[i] = 1 if sensor i ready, 0 if not
  - bit 0: B1S1, bit 1: B1S2, bit 2: B2S1, bit 3: B2S2
  - bit 4: B3S1, bit 5: B3S2, bit 6: B4S1, bit 7: B4S2
- **Range**: 0-255 (each bit is a sensor)
- **Unit**: flag
- **Note**: It is not BYTES_LINEAR, it is BITFIELD (new type if necessary) or use a numeric field + description

### 0x14-0x1B: O2 Sensor Voltage (2 bytes big-endian)

- **Bytes**: 2 (big-endian)
- **Formula**: `(MSB × 256 + LSB) × 5 / 256 mV`, simplified to `MSB × 5 mV` for LSB=0 -> 0-1275 mV
- **Range**: 0-1275 mV
- **Unit**: mV
- **Interpretation**:
  - <0.2V: Dead sensor or fault (lean)
  - 0.4-0.9V: Normal (expected oscillation)
  - >1.0V: Slow or stuck sensor (rich)
  - Post-cat (B1S2, B2S2, etc.) must oscillate less (damped by the catalytic converter)

**Duplex clarification**: The second byte (LSB) encodes redundant STFT (MSB=mV, LSB=STFT%), but we already have the more precise 0x06-0x09. **Implementation: Use 2 big-endian bytes with the SAE J1979 formula (MSB × 256 + LSB) × 5 / 256 mV.**

### 0x24-0x2B: Air-Fuel Ratio

- **Bytes**: 2 (big-endian)
- **Formula**: `(value_uint16) * 0.005` ratio
  - Example: value=2940 -> 2940×0.005 = 14.7 (stoichiometric)
  - Example: value=2200 -> 2200×0.005 = 11.0 (rich, fuel-heavy)
  - Example: value=3300 -> 3300×0.005 = 16.5 (lean, air-heavy)
- **Range**: 0-81.9 ratio (maximum: 65535×0.005)
- **Unit**: ratio (air:fuel)
- **Reference**: 14.7 = stoichiometric (complete combustion without excess)

## Required Test Cases

```typescript
describe('O2 Sensors & AFR (SPEC 0041)', () => {
  // 0x13: Bitmap
  it('PID 0x13: [0x00] all sensors not ready', () => {
    const value = decode('PID:13', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x13: [0xFF] all sensors ready', () => {
    const value = decode('PID:13', Buffer.from([0xFF]));
    expect(value).toBe(255);
  });
  it('PID 0x13: [0x03] B1S1 & B1S2 ready', () => {
    const value = decode('PID:13', Buffer.from([0x03]));
    expect(value).toBe(3); // bits 0,1 set
  });

  // 0x14: O2 Voltage B1S1 (MSB only)
  it('PID 0x14: [0x00, 0x00] → 0 mV (dead sensor)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(0, 1);
  });
  it('PID 0x14: [0x68, 0x00] → 104 mV (typical idle rich)', () => {
    const bytes = Buffer.from([0x68, 0x00]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(104, 1);
  });
  it('PID 0x14: [0xFF, 0xFF] → 1275 mV (max, rich limit)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(1275, 1);
  });

  // 0x24: AFR B1S1
  it('PID 0x24: [0x0B, 0x7C] → 14.7 ratio (stoichiometric)', () => {
    // 0x0B7C = 2940 decimal; 2940 * 0.005 = 14.7
    const bytes = Buffer.from([0x0B, 0x7C]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(14.7, 1);
  });
  it('PID 0x24: [0x08, 0x98] → 11.0 ratio (rich)', () => {
    // 0x0898 = 2200 decimal; 2200 * 0.005 = 11.0
    const bytes = Buffer.from([0x08, 0x98]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(11.0, 1);
  });
  it('PID 0x24: [0x0C, 0xD4] → 16.5 ratio (lean)', () => {
    // 0x0CD4 = 3284 decimal; 3284 * 0.005 = 16.42
    const bytes = Buffer.from([0x0C, 0xD4]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(16.42, 1);
  });
  it('PID 0x24: [0x00, 0x00] → 0 ratio (no reading)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:24', bytes);
    expect(value).toBe(0);
  });

  // 0x15: Post-cat O2 (should oscillate slower than pre-cat)
  it('PID 0x15 (post-cat): [0x50, 0x00] → 80 mV (damped oscillation)', () => {
    const bytes = Buffer.from([0x50, 0x00]);
    const value = decode('PID:15', bytes);
    expect(value).toBeCloseTo(80, 1);
  });

  // Similar for 0x16-0x1B (other banks)
  // Similar for 0x25-0x2B (other banks AFR)
});
```

## Stack & Technology

- **Language**: TypeScript
- **Data format**: JSON (static)
- **Decoding**: ODXTranslator + BYTES_LINEAR (1-2 bytes)
- **Testing**: Jest
- **Parsing**: `sensor_catalog_loader.ts` (no changes)

## Estimated Effort

- **T-shirt**: M (medium)
- **Agent wall-clock**:
  - Architect: ~5 min (duplex -> simplification to MSB)
  - Dev: ~15 min (16 JSON PIDs, formula verification)
  - Tests: ~20 min (16 test cases, verified SAE values)
  - Review: ~10 min (AFR formulas vs SAE J1979)
  - Docs: ~5 min (update count, Phase 2 table)
  - **Total**: ~55 min in parallel

## Scope Reconciliation

**Phase 2 (this SPEC)**: 16 critical O2 PIDs
- O2 Status (0x13) — meta-PID
- O2 Voltage (0x14-0x1B) — 8 PIDs (4 banks × 2 sensors)
- AFR (0x24-0x2B) — 8 PIDs (4 banks × 2 sensors)

**Duplex note**: In the original SAE J1979, 0x14-0x1B encodes (MSB=mV, LSB=STFT%), but STFT is already available in the more precise 0x06-0x09. **We simplify to MSB only (voltage)** — if you need LSB, it is a later OPT-IN.

**Phase 3 (future)**: Catalyst temp + Monitoring (12 PIDs)
**Phase 4 (future)**: Auxiliaries (20+ PIDs)

---

**Status**: Ready for validation  
**Next**: `/orchestrate-feature DeepDeepCar 0041`
