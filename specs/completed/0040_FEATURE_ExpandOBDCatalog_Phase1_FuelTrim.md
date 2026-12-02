# SPEC 0040: Expand OBD-II Catalog Phase 1 — Fuel Diagnostics

## Objective
Add 7 critical PIDs to the standard OBD-II catalog to enable complete diagnostics of fuel problems, vacuum leaks and rail pressure — increasing from 18 to 25 base PIDs.

## Problem/Context

DeepDeepCar currently supports reading any Mode 01 PID, but the catalog (`obd_standard_catalog.json`) includes only 18 standard PIDs, omitting parameters critical for diagnostics:

- **No Fuel Trim (0x06-0x09)**: Impossible to detect vacuum leaks (unmetered air intake), dirty MAF, or a faulty pressure regulator. These are the most common diagnostics in workshops.
- **No Rail Pressure (0x22-0x23)**: Fuel pressure out of range cannot be diagnosed, indicative of a weak pump or failed regulator.
- **No MIL Distance (0x20)**: There is no context about the age of the fault (just occurred vs. chronic).

The use-case user specifically asked to be able to diagnose an air filter with a vacuum leak using STFT — this becomes RF1 of this SPEC.

## Functional Requirements

- [x] RF1: Add PID 0x06 (Short Term Fuel Trim Bank 1) — signed decoding [-100%, +99.22%]
- [x] RF2: Add PID 0x07 (Long Term Fuel Trim Bank 1) — signed decoding [-100%, +99.22%]
- [x] RF3: Add PID 0x08 (Short Term Fuel Trim Bank 2) — signed decoding [-100%, +99.22%]
- [x] RF4: Add PID 0x09 (Long Term Fuel Trim Bank 2) — signed decoding [-100%, +99.22%]
- [x] RF5: Add PID 0x20 (Distance traveled with MIL on) — range 0-65535 km
- [x] RF6: Add PID 0x22 (Relative fuel rail pressure) — range 0-4095.9 kPa
- [x] RF7: Add PID 0x23 (Absolute fuel rail pressure) — range 0-655.350 kPa
- [x] RF8: Each PID includes a `decode` definition with BYTES_LINEAR formula, `min`, `max`, `vizKind` (gauge/line)
- [x] RF9: Each PID categorized under "Combustible" (Fuel) with `category` in JSON

## Non-Functional Requirements

- RNF1: The resulting JSON must be valid (parseable by `JSON.parse()`)
- RNF2: Each decoding formula must be verified against the SAE J1979 standard
- RNF3: min/max ranges must match the specification (not rounded)
- RNF4: Visualization (gauge for % trim, line for distance/pressure) must be ergonomic
- RNF5: Catalog grows from ~1.2 kB to ~1.4 kB (no impact on APK size)

## Acceptance Criteria

- [x] CA1: JSON in `obd_standard_catalog.json` is valid after adding 7 PIDs
- [x] CA2: Each PID is parseable by `sensor_catalog_loader.ts` (no parser changes required)
- [x] CA3: Correct decoding: 0x06 with bytes [0x80] -> 0% (neutral), [0x7F] -> -0.78%
- [x] CA4: Correct decoding: 0x22 with bytes [0x10, 0x00] -> 256 kPa (4096 × 0.0625)
- [x] CA5: Correct decoding: 0x23 with bytes [0x00, 0x00] -> 0 kPa, [0xFF, 0xFF] -> 655.350 kPa
- [x] CA6: Unit tests verify decoding for all 7 PIDs (in `sensor_catalog_loader.test.ts`)
- [x] CA7: `docs/index.html` updated with the new coverage (25 PIDs vs. 18 previously)
- [x] CA8: Commit includes updated catalog + tests + documentation

## Affected Files

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +7 PIDs
└── sensor_catalog_loader.test.ts      ← +7 test cases (decoding)

docs/
├── index.html                         ← +1 line in stats (PIDs count)
└── LESSONS.md                         ← (if there is learning from this cycle)
```

## Architectural Decisions

1. **BYTES_LINEAR vs bitfield**: Fuel Trim and Pressure are signed/unsigned linear, not bitmaps. Use `BYTES_LINEAR` directly.
2. **Category = "Combustible"**: Group all under the existing category (do not create a new one).
3. **vizKind for Trim**: `gauge` (ranges -100 to +100, easy to interpret visually).
4. **vizKind for Pressure**: `line` (temporal trend, detect fluctuations).
5. **No logical validation**: The catalog is inert — validation ("is this value normal?") stays in the usage context (manual user diagnostics or future alerts).

## Decoding Formulas (SAE J1979)

### 0x06: Short Term Fuel Trim Bank 1
- **Bytes**: 1
- **Formula**: `(value - 128) * 100 / 128` — Neutral point: 0x80 (128) = 0%
- **Range**: -100% to +99.22%
- **Unit**: %
- **Interpretation**: Short-term adjustment; >15% = serious problem (vacuum leak, dirty MAF, regulator failure). 0x80 is neutral (no adjustment)

### 0x07: Long Term Fuel Trim Bank 1
- **Bytes**: 1
- **Formula**: `(value - 128) * 100 / 128`
- **Range**: -100% to +99.22%
- **Interpretation**: Adaptive (long-term) adjustment pattern; combined with STFT confirms whether it is transient or chronic

### 0x08, 0x09: STFT/LTFT Bank 2
- **Identical to 0x06/0x07** (engines with a bank 2 of cylinders)

### 0x20: Distance with MIL on
- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 * 1 km`
- **Range**: 0-65535 km
- **Interpretation**: If low (<10 km), recent fault; if high (>1000 km), chronic problem without reset

### 0x22: Fuel rail pressure (relative)
- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 * 0.0625 kPa` — Example: 0x1000 (4096 dec) × 0.0625 = 256 kPa
- **Range**: 0-4095.9 kPa (maximum: 65535 × 0.0625)
- **Unit**: kPa
- **Interpretation**: Working pressure; if low = weak pump

### 0x23: Fuel rail pressure (absolute)
- **Bytes**: 2 (big-endian)
- **Formula**: `value_uint16 * 0.01 kPa`
- **Range**: 0-655.35 kPa (absolute pressure = relative + atmospheric pressure ~100 kPa)
- **Interpretation**: Redundancy with 0x22 for cross diagnostics

## Domain Entities / Value Objects

Not applicable — this SPEC is purely data (JSON catalog update, no new domain logic).

## Required Tests

```typescript
// sensor_catalog_loader.test.ts

describe('OBD Standard Catalog — Fuel Trim & Pressure PIDs', () => {
  it('PID 0x06 (STFT Bank 1): [0x80] decodes to 0% (neutral)', () => {
    const bytes = Buffer.from([0x80]);
    const value = decode('PID:06', bytes); // use ODXTranslator
    expect(value).toBeCloseTo(0, 1);
  });

  it('PID 0x06: [0x7F] decodes to -0.78%', () => {
    const bytes = Buffer.from([0x7F]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(-0.78, 1);
  });

  it('PID 0x06: [0xFF] decodes to +99.22%', () => {
    const bytes = Buffer.from([0xFF]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(99.22, 1);
  });

  it('PID 0x06: [0x00] decodes to -100%', () => {
    const bytes = Buffer.from([0x00]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(-100.0, 1);
  });

  // Repeat the pattern for 0x07, 0x08, 0x09

  it('PID 0x20: [0x00, 0x64] decodes to 100 km', () => {
    const bytes = Buffer.from([0x00, 0x64]);
    const value = decode('PID:20', bytes);
    expect(value).toBe(100);
  });

  it('PID 0x20: [0xFF, 0xFF] decodes to 65535 km', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:20', bytes);
    expect(value).toBe(65535);
  });

  it('PID 0x22: [0x10, 0x00] decodes to 256 kPa (4096 × 0.0625)', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:22', bytes);
    expect(value).toBeCloseTo(256, 0);
  });

  it('PID 0x23: [0x00, 0x00] decodes to 0 kPa', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:23', bytes);
    expect(value).toBe(0);
  });

  it('PID 0x23: [0xFF, 0xFF] decodes to 655.35 kPa', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:23', bytes);
    expect(value).toBeCloseTo(655.35, 1);
  });
});
```

## Stack & Technology

- **Language**: TypeScript
- **Data format**: JSON (static, bundled in the APK)
- **Decoding**: ODXTranslator (existing) + BYTES_LINEAR formulas
- **Testing**: Jest (TypeScript)
- **Parsing**: JSON.parse (native) + `sensor_catalog_loader.ts`

## Estimated Effort

- **T-shirt**: M (medium)
- **Agent wall-clock**:
  - Architect: ~5 min (trivial design, existing specs)
  - Dev: ~10 min (copy the JSON structure x7, verify formulas)
  - Tests: ~15 min (7 test cases + coverage)
  - Review: ~5 min (JSON format, formulas vs spec)
  - Docs: ~5 min (update count in index.html)
  - **Total**: ~40 min in parallel

## Scope Reconciliation

**Phase 1 (this SPEC)**: 7 critical, directly useful PIDs
- Fuel Trim (0x06-0x09) <- the user specifically asked for it
- Rail Pressure (0x22-0x23) <- pump diagnostics
- MIL Distance (0x20) <- fault context

**Phase 2 (future, backlog)**: O2 sensors (0x13-0x1B, 0x24-0x2B) — 16 PIDs
**Phase 3 (future, backlog)**: Catalyst + auxiliaries (30+ remaining PIDs)

This SPEC is deliberately small (7 PIDs) to allow feedback and corrections before expanding.

---

**Status**: Ready for validation (prompt-score ≥7/10 expected)
**Next**: `/orchestrate-feature DeepDeepCar 0040` for implementation
