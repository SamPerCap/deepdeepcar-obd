# DESIGN CONTRACT — SPEC 0032: Bundled identification catalog + `identifyCodes()`

**Agent**: Architect (Fable) · **Date**: 2026-07-22 · **Consumers**: Tests Agent and Dev Agent IN PARALLEL on disjoint files (`*.test.ts*` vs. production). Both implement EXACTLY what is prescribed here: signatures, names, data shapes and oracle values are normative.

---

## 0. Summary and key decisions

1. **`SensorDefinition`** (immutable interface, `core/value_objects/sensor_definition.ts`) with `decode: SensorDecodeSpec` — discriminated union `BYTES_LINEAR` (big-endian N bytes, `raw*mul/div+offset`), `LINEAR` (byte0 `scale/offset`, compatible with current ODX) and `BITFIELD` (`bitPosition`). SAE coefficients are represented as a rational `mul/div` (e.g. `A*100/255` → `mul:100, div:255`) to avoid inexact floats in JSON.
2. **Two new JSONs in `infrastructure/`**: `obd_standard_catalog.json` (18 Mode 01 PIDs, §3) and `vag_did_catalog.json` (3 migrated HVAC DIDs, §4). Self-descriptive entries (they carry explicit `kind`/`source`). Fail-fast Zod validation (`sensor_catalog_schema.ts`) → `InvalidFormulaConfigError` (EXISTING exception, `@/core/exceptions/odx_error` — **zero new error classes**).
3. **KEY DECISION — `odx_formulas.json` DISAPPEARS (it is deleted)**: `odx_formula_loader.ts` is rewritten to DERIVE the same `ReadonlyMap<string, ODXFormula>` (keys `IDE00193`/`IDE00201`/`IDE00202`, byte-identical shapes) from `vag_did_catalog.json` via `toOdxFormula()`. `sensor_reader.ts` IS NOT TOUCHED (it keeps calling `loadOdxFormulas()`); `odx_formula_loader.test.ts` stays green without modification (§8). Single source of truth, no duplication.
4. **OCP over the existing pattern**: `odx_formula_schema.ts` gains the `BYTES_LINEAR` type and `odx_formula_strategies.ts` the `applyBytesLinear` strategy (the exhaustive mapped type forces adding it or it does not compile). `odx_translator.ts` IS NOT TOUCHED.
5. **`identifyCodes(discovered, index?)`** in `lib/identify_codes.ts`: pure, cross-references `${kind}:${code}` against the catalog index; only `SUPPORTED` produces an entry (§6).
6. **Backward-compatible derivatives** (FR5): `sensor_catalog.ts` and `sensor_display_catalog.ts` keep ALL their exports with shapes and VALUES identical to the current ones, now derived from the VAG catalog (§7). No existing test is modified (§9).
7. **VAG hex codes**: `0093`/`0001`/`0002` — consistent with `defaultDidMap()` of `did_codec.ts` (the only source in the repo of the IDE↔bytes relation: `IDE00193→[0x00,0x93]`, `IDE00201→[0x00,0x01]`, `IDE00202→[0x00,0x02]`) and with AC2 of the SPEC (`0093`). Documented risk in §10-R1/R2.
8. **All oracles verified programmatically** (lesson §14): 37 bytes→value pairs + 18 min/max ranges + uniqueness of 21 keys — full log in §5.

---

## 1. Files

| File (absolute path under `E:\Code\Coche\`) | Action | Agent |
|---|---|---|
| `packages/mobile/src/core/value_objects/sensor_definition.ts` | NEW | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_schema.ts` | NEW | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_loader.ts` | NEW | Dev |
| `packages/mobile/src/infrastructure/obd_standard_catalog.json` | NEW | Dev |
| `packages/mobile/src/infrastructure/vag_did_catalog.json` | NEW | Dev |
| `packages/mobile/src/lib/identify_codes.ts` | NEW | Dev |
| `packages/mobile/src/infrastructure/odx_formula_schema.ts` | MODIFIED (adds `BYTES_LINEAR`) | Dev |
| `packages/mobile/src/infrastructure/odx_formula_strategies.ts` | MODIFIED (adds strategy) | Dev |
| `packages/mobile/src/infrastructure/odx_formula_loader.ts` | REWRITTEN (derives from the VAG catalog) | Dev |
| `packages/mobile/src/infrastructure/odx_formulas.json` | **DELETED** | Dev |
| `packages/mobile/src/lib/sensor_catalog.ts` | MODIFIED (derived) | Dev |
| `packages/mobile/src/lib/sensor_display_catalog.ts` | MODIFIED (derived) | Dev |
| `packages/mobile/jest.config.js` | MODIFIED (comment only, §11) | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_loader.test.ts` | NEW | Tests |
| `packages/mobile/src/lib/identify_codes.test.ts` | NEW | Tests |
| `packages/mobile/src/lib/standard_pid_decode.test.ts` | NEW (AC4 data-driven) | Tests |
| `packages/mobile/src/infrastructure/odx_formula_strategies.test.ts` | NEW (BYTES_LINEAR only) | Tests |

**NOT TOUCHED** (production): `sensor_reader.ts`, `odx_translator.ts`, `discovered_code_view.ts`, `discovered_code.ts`, `did_codec.ts`, no screen/component/hook/store. **NO existing test is touched** (list in §9). **NOTHING in `packages/backend` is touched** (its own `odx_formulas.json` remains; the mobile copy diverges deliberately since 0026/0032).

---

## 2. Complete types and interfaces

### 2.1 `packages/mobile/src/core/value_objects/sensor_definition.ts` (NEW — normative complete code)

```ts
import type { CodeKind } from '@/core/value_objects/discovered_code';

/** Origin of the catalog entry (FR1). */
export type SensorSource = 'obd_standard' | 'vag_curated';

/** Intended render shape (same literal union as VizKind of sensor_display_catalog). */
export type SensorVizKind = 'line' | 'gauge' | 'boolean';

/** Linear by bytes SAE J1979 style: raw = big-endian(bytes) → raw * mul / div + offset. */
export interface BytesLinearDecode {
  readonly type: 'BYTES_LINEAR';
  /** Number of expected big-endian bytes (1..4). */
  readonly bytes: number;
  readonly mul: number;
  /** Never 0 (validated by the catalog's Zod schema). */
  readonly div: number;
  readonly offset: number;
}

/** Linear 1-byte scale/offset — compatible with the current ODX LINEAR formulas. */
export interface ScaleOffsetDecode {
  readonly type: 'LINEAR';
  readonly scale: number;
  readonly offset: number;
}

/** Isolated bit of byte 0 — compatible with the current ODX BITFIELD formulas. */
export interface BitfieldDecode {
  readonly type: 'BITFIELD';
  /** 0..7. */
  readonly bitPosition: number;
}

export type SensorDecodeSpec = BytesLinearDecode | ScaleOffsetDecode | BitfieldDecode;

/**
 * Entry of the bundled identification catalog (FR1). `code` uses EXACTLY
 * the format of DiscoveredCode.id (uppercase hex without 0x: PID 2 chars, DID 4 chars)
 * so that the identifyCodes cross-reference is a direct lookup.
 */
export interface SensorDefinition {
  readonly kind: CodeKind;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly decode: SensorDecodeSpec;
  readonly category: string;
  /** Required except for BITFIELD decode (the schema enforces it). */
  readonly min?: number;
  readonly max?: number;
  readonly vizKind: SensorVizKind;
  readonly decimals: number;
  readonly source: SensorSource;
  /** Legacy ODX label ('IDE00193') — VAG entries only. Key of the
   * loadOdxFormulas() map and `did` of the backward-compatible derivatives (FR5). */
  readonly odxId?: string;
}

/** Canonical cross-reference key of the catalog: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}
```

### 2.2 `odx_formula_schema.ts` (MODIFIED — normative diff)

Add after `lookupFormulaSchema` (nothing existing is touched; `odxFormulaFileSchema` IS KEPT exported even though the loader stops using it):

```ts
// SPEC 0032: linear by bytes SAE J1979 style (big-endian raw of `bytes` bytes
// → raw * mul / div + offset). Rational mul/div for coefficients that are not
// exact in binary (e.g. 100/255).
const bytesLinearFormulaSchema = z.object({
  name: z.string().min(1),
  type: z.literal('BYTES_LINEAR'),
  bytes: z.number().int().min(1).max(4),
  mul: z.number(),
  div: z.number().refine((d) => d !== 0, { message: 'div must not be 0' }),
  offset: z.number(),
  unit: z.string().min(1),
  normalRange: normalRangeSchema
});
```

The union becomes:

```ts
export const odxFormulaSchema = z.discriminatedUnion('type', [
  linearFormulaSchema,
  bitfieldFormulaSchema,
  lookupFormulaSchema,
  bytesLinearFormulaSchema
]);
```

And the exported type is added (next to the existing ones):

```ts
export type BytesLinearFormula = z.infer<typeof bytesLinearFormulaSchema>;
```

### 2.3 `odx_formula_strategies.ts` (MODIFIED — normative diff)

Add the import of `BytesLinearFormula` to the existing import list from `@/infrastructure/odx_formula_schema`, and the function (the 3 existing strategies are NOT rewritten):

```ts
function applyBytesLinear(formula: BytesLinearFormula, rawBytes: Buffer): number {
  if (rawBytes.length < formula.bytes) {
    throw new InvalidSensorDataError(
      `BYTES_LINEAR requires ${formula.bytes} byte(s), got ${rawBytes.length}.`
    );
  }
  let raw = 0;
  for (let i = 0; i < formula.bytes; i += 1) {
    raw = raw * 256 + rawBytes[i];
  }
  return (raw * formula.mul) / formula.div + formula.offset;
}
```

And in the exhaustive map: `BYTES_LINEAR: applyBytesLinear` (if omitted, it DOES NOT COMPILE — that is the point of the mapped type). Extra bytes after `formula.bytes` are ignored (same criterion the translator documents for 1 byte).

---

## 3. `obd_standard_catalog.json` — FULL NORMATIVE CONTENT

18 SAE J1979 Mode 01 PIDs. `min`/`max` = full decodable range (min = decode(0x00…), max = decode(0xFF…)) — verified in §5. Copy VERBATIM:

```json
[
  { "kind": "PID", "code": "04", "source": "obd_standard", "name": "Carga calculada del motor", "unit": "%", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 100, "div": 255, "offset": 0 }, "category": "Motor", "min": 0, "max": 100, "vizKind": "gauge", "decimals": 0 },
  { "kind": "PID", "code": "05", "source": "obd_standard", "name": "Temperatura refrigerante", "unit": "°C", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": -40 }, "category": "Motor", "min": -40, "max": 215, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "0A", "source": "obd_standard", "name": "Presión de combustible", "unit": "kPa", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 3, "div": 1, "offset": 0 }, "category": "Combustible", "min": 0, "max": 765, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "0B", "source": "obd_standard", "name": "Presión colector admisión", "unit": "kPa", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": 0 }, "category": "Admisión", "min": 0, "max": 255, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "0C", "source": "obd_standard", "name": "Régimen motor", "unit": "rpm", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 4, "offset": 0 }, "category": "Motor", "min": 0, "max": 16383.75, "vizKind": "gauge", "decimals": 0 },
  { "kind": "PID", "code": "0D", "source": "obd_standard", "name": "Velocidad del vehículo", "unit": "km/h", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": 0 }, "category": "Vehículo", "min": 0, "max": 255, "vizKind": "gauge", "decimals": 0 },
  { "kind": "PID", "code": "0E", "source": "obd_standard", "name": "Avance de encendido", "unit": "°", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 2, "offset": -64 }, "category": "Motor", "min": -64, "max": 63.5, "vizKind": "line", "decimals": 1 },
  { "kind": "PID", "code": "0F", "source": "obd_standard", "name": "Temperatura aire admisión", "unit": "°C", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": -40 }, "category": "Admisión", "min": -40, "max": 215, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "10", "source": "obd_standard", "name": "Caudal másico de aire (MAF)", "unit": "g/s", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 100, "offset": 0 }, "category": "Admisión", "min": 0, "max": 655.35, "vizKind": "line", "decimals": 1 },
  { "kind": "PID", "code": "11", "source": "obd_standard", "name": "Posición del acelerador", "unit": "%", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 100, "div": 255, "offset": 0 }, "category": "Admisión", "min": 0, "max": 100, "vizKind": "gauge", "decimals": 0 },
  { "kind": "PID", "code": "1F", "source": "obd_standard", "name": "Tiempo desde arranque", "unit": "s", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 1, "offset": 0 }, "category": "Vehículo", "min": 0, "max": 65535, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "21", "source": "obd_standard", "name": "Distancia con MIL encendida", "unit": "km", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 1, "offset": 0 }, "category": "Vehículo", "min": 0, "max": 65535, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "2F", "source": "obd_standard", "name": "Nivel de combustible", "unit": "%", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 100, "div": 255, "offset": 0 }, "category": "Combustible", "min": 0, "max": 100, "vizKind": "gauge", "decimals": 0 },
  { "kind": "PID", "code": "33", "source": "obd_standard", "name": "Presión barométrica", "unit": "kPa", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": 0 }, "category": "Ambiente", "min": 0, "max": 255, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "42", "source": "obd_standard", "name": "Tensión del módulo de control", "unit": "V", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 1000, "offset": 0 }, "category": "Eléctrico", "min": 0, "max": 65.535, "vizKind": "line", "decimals": 1 },
  { "kind": "PID", "code": "46", "source": "obd_standard", "name": "Temperatura ambiente", "unit": "°C", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": -40 }, "category": "Ambiente", "min": -40, "max": 215, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "5C", "source": "obd_standard", "name": "Temperatura del aceite", "unit": "°C", "decode": { "type": "BYTES_LINEAR", "bytes": 1, "mul": 1, "div": 1, "offset": -40 }, "category": "Motor", "min": -40, "max": 215, "vizKind": "line", "decimals": 0 },
  { "kind": "PID", "code": "5E", "source": "obd_standard", "name": "Consumo instantáneo", "unit": "L/h", "decode": { "type": "BYTES_LINEAR", "bytes": 2, "mul": 1, "div": 20, "offset": 0 }, "category": "Combustible", "min": 0, "max": 3276.75, "vizKind": "line", "decimals": 1 }
]
```

## 4. `vag_did_catalog.json` — FULL NORMATIVE CONTENT

Migrates `odx_formulas.json` (same scale/offset/ranges). **The ORDER is normative** (IDE00193 first → derived `DEFAULT_SENSOR`/`DEFAULT_PINNED`). Copy VERBATIM:

```json
[
  { "kind": "DID", "code": "0093", "source": "vag_curated", "odxId": "IDE00193", "name": "Presión Refrigerante HVAC", "unit": "bar", "decode": { "type": "LINEAR", "scale": 0.5, "offset": 0 }, "category": "Climatización", "min": 5, "max": 16, "vizKind": "gauge", "decimals": 1 },
  { "kind": "DID", "code": "0001", "source": "vag_curated", "odxId": "IDE00201", "name": "Corriente N280 Compresor", "unit": "mA", "decode": { "type": "LINEAR", "scale": 1, "offset": 0 }, "category": "Climatización", "min": 0, "max": 300, "vizKind": "line", "decimals": 0 },
  { "kind": "DID", "code": "0002", "source": "vag_curated", "odxId": "IDE00202", "name": "Estado Activación Compresor", "unit": "boolean", "decode": { "type": "BITFIELD", "bitPosition": 0 }, "category": "Climatización", "vizKind": "boolean", "decimals": 0 }
]
```

(`IDE00202` without `min`/`max` on purpose: the derived `SENSOR_CATALOG` must leave both `undefined` — asserted by `sensor_catalog.test.ts`.)

---

## 5. Formula table + PROGRAMMATICALLY VERIFIED oracles

Script: `scratchpad/verify_0032_oracles.js` (real node, not mental computation). **Full output of the run (exit 0)**:

```
PID 04 Carga calculada del motor: [0xFF] -> 100 % (expected 100) OK
PID 04 Carga calculada del motor: [0x33] -> 20 % (expected 20) OK
PID 04 Carga calculada del motor: [0x00] -> 0 % (expected 0) OK
PID 05 Temperatura refrigerante: [0x87] -> 95 °C (expected 95) OK
PID 05 Temperatura refrigerante: [0x00] -> -40 °C (expected -40) OK
PID 0A Presión de combustible: [0x64] -> 300 kPa (expected 300) OK
PID 0A Presión de combustible: [0x00] -> 0 kPa (expected 0) OK
PID 0B Presión colector admisión: [0x65] -> 101 kPa (expected 101) OK
PID 0C Régimen motor: [0x1A,0xF8] -> 1726 rpm (expected 1726) OK
PID 0C Régimen motor: [0x00,0x00] -> 0 rpm (expected 0) OK
PID 0C Régimen motor: [0xFF,0xFE] -> 16383.5 rpm (expected 16383.5) OK
PID 0D Velocidad del vehículo: [0x78] -> 120 km/h (expected 120) OK
PID 0D Velocidad del vehículo: [0x00] -> 0 km/h (expected 0) OK
PID 0E Avance de encendido: [0x80] -> 0 ° (expected 0) OK
PID 0E Avance de encendido: [0x9B] -> 13.5 ° (expected 13.5) OK
PID 0F Temperatura aire admisión: [0x46] -> 30 °C (expected 30) OK
PID 10 Caudal másico de aire (MAF): [0x01,0xF4] -> 5 g/s (expected 5) OK
PID 10 Caudal másico de aire (MAF): [0x0B,0xB8] -> 30 g/s (expected 30) OK
PID 11 Posición del acelerador: [0xCC] -> 80 % (expected 80) OK
PID 11 Posición del acelerador: [0xFF] -> 100 % (expected 100) OK
PID 1F Tiempo desde arranque: [0x00,0x3C] -> 60 s (expected 60) OK
PID 1F Tiempo desde arranque: [0x0E,0x10] -> 3600 s (expected 3600) OK
PID 21 Distancia con MIL encendida: [0x01,0x2C] -> 300 km (expected 300) OK
PID 2F Nivel de combustible: [0x66] -> 40 % (expected 40) OK
PID 2F Nivel de combustible: [0xFF] -> 100 % (expected 100) OK
PID 33 Presión barométrica: [0x63] -> 99 kPa (expected 99) OK
PID 42 Tensión del módulo de control: [0x36,0xB0] -> 14 V (expected 14) OK
PID 42 Tensión del módulo de control: [0x2E,0xE0] -> 12 V (expected 12) OK
PID 46 Temperatura ambiente: [0x51] -> 41 °C (expected 41) OK
PID 5C Temperatura del aceite: [0x8C] -> 100 °C (expected 100) OK
PID 5E Consumo instantáneo: [0x00,0xC8] -> 10 L/h (expected 10) OK
PID 5E Consumo instantáneo: [0x01,0x2C] -> 15 L/h (expected 15) OK
DID 0093 IDE00193 LINEAR scale=0.5 offset=0: -> 10 (expected 10) OK
DID 0093 IDE00193 LINEAR scale=0.5 offset=0: -> 13 (expected 13) OK
DID 0001 IDE00201 LINEAR scale=1 offset=0: -> 150 (expected 150) OK
DID 0002 IDE00202 BITFIELD bit0: -> 1 (expected 1) OK
DID 0002 IDE00202 BITFIELD bit0: -> 0 (expected 0) OK
RANGE PID 04: min=0 max=100 (expected 0..100) OK
RANGE PID 05: min=-40 max=215 (expected -40..215) OK
RANGE PID 0A: min=0 max=765 (expected 0..765) OK
RANGE PID 0B: min=0 max=255 (expected 0..255) OK
RANGE PID 0C: min=0 max=16383.75 (expected 0..16383.75) OK
RANGE PID 0D: min=0 max=255 (expected 0..255) OK
RANGE PID 0E: min=-64 max=63.5 (expected -64..63.5) OK
RANGE PID 0F: min=-40 max=215 (expected -40..215) OK
RANGE PID 10: min=0 max=655.35 (expected 0..655.35) OK
RANGE PID 11: min=0 max=100 (expected 0..100) OK
RANGE PID 1F: min=0 max=65535 (expected 0..65535) OK
RANGE PID 21: min=0 max=65535 (expected 0..65535) OK
RANGE PID 2F: min=0 max=100 (expected 0..100) OK
RANGE PID 33: min=0 max=255 (expected 0..255) OK
RANGE PID 42: min=0 max=65.535 (expected 0..65.535) OK
RANGE PID 46: min=-40 max=215 (expected -40..215) OK
RANGE PID 5C: min=-40 max=215 (expected -40..215) OK
RANGE PID 5E: min=0 max=3276.75 (expected 0..3276.75) OK
KEYS: 21 unique=21 OK

ALL ORACLES VERIFIED OK
```

**Additional verified property**: every expected value is exact in steps of 0.1, so `ODXTranslator` (rounding to 0.1) returns EXACTLY these values → the tests use `toBe()`, never `toBeCloseTo()`. (That is why the ceiling vector of 0C is `[0xFF,0xFE] → 16383.5` and not `0xFFFF → 16383.75`, which the translator would round to 16383.8.)

---

## 6. New production code — complete normative code

### 6.1 `packages/mobile/src/infrastructure/sensor_catalog_schema.ts`

```ts
import { z } from 'zod';

/**
 * Zod schemas of the bundled identification catalog (SPEC 0032).
 * Same fail-fast criterion as odx_formula_schema.ts: a malformed JSON
 * blows up on load (InvalidFormulaConfigError via the loader), not as a
 * silent NaN at runtime.
 */

const decodeSpecSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('BYTES_LINEAR'),
    bytes: z.number().int().min(1).max(4),
    mul: z.number(),
    div: z.number().refine((d) => d !== 0, { message: 'div must not be 0' }),
    offset: z.number()
  }),
  z.object({ type: z.literal('LINEAR'), scale: z.number(), offset: z.number() }),
  z.object({ type: z.literal('BITFIELD'), bitPosition: z.number().int().min(0).max(7) })
]);

const baseEntryShape = {
  name: z.string().min(1),
  unit: z.string().min(1),
  decode: decodeSpecSchema,
  category: z.string().min(1),
  min: z.number().optional(),
  max: z.number().optional(),
  vizKind: z.enum(['line', 'gauge', 'boolean']),
  decimals: z.number().int().min(0)
} as const;

/** min/max required except BITFIELD (which is bounded to [0,1] by definition). */
function requiresRange(entry: { decode: { type: string }; min?: number; max?: number }): boolean {
  return entry.decode.type === 'BITFIELD' || (entry.min !== undefined && entry.max !== undefined);
}
const RANGE_MESSAGE = { message: 'non-BITFIELD entries require min and max' };

export const obdStandardEntrySchema = z
  .object({
    kind: z.literal('PID'),
    code: z.string().regex(/^[0-9A-F]{2}$/),
    source: z.literal('obd_standard'),
    ...baseEntryShape
  })
  .refine(requiresRange, RANGE_MESSAGE);

export const vagDidEntrySchema = z
  .object({
    kind: z.literal('DID'),
    code: z.string().regex(/^[0-9A-F]{4}$/),
    source: z.literal('vag_curated'),
    odxId: z.string().regex(/^IDE[0-9A-F]+$/),
    ...baseEntryShape
  })
  .refine(requiresRange, RANGE_MESSAGE);

function uniqueCodes(entries: ReadonlyArray<{ kind: string; code: string }>): boolean {
  return new Set(entries.map((e) => `${e.kind}:${e.code}`)).size === entries.length;
}
const UNIQUE_MESSAGE = { message: 'duplicate kind:code in catalog' };

export const obdStandardCatalogSchema = z.array(obdStandardEntrySchema).min(1).refine(uniqueCodes, UNIQUE_MESSAGE);
export const vagDidCatalogSchema = z.array(vagDidEntrySchema).min(1).refine(uniqueCodes, UNIQUE_MESSAGE);
```

### 6.2 `packages/mobile/src/infrastructure/sensor_catalog_loader.ts`

```ts
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { obdStandardCatalogSchema, vagDidCatalogSchema } from '@/infrastructure/sensor_catalog_schema';
import obdStandardCatalogJson from '@/infrastructure/obd_standard_catalog.json';
import vagDidCatalogJson from '@/infrastructure/vag_did_catalog.json';

/**
 * Loads the identification catalogs bundled by Metro (static imports,
 * no fs — same pattern as the old odx_formula_loader).
 * Validates with Zod and memoizes: the JSON is parsed only once per process.
 * OCP: adding a sensor = adding a JSON entry, zero code changes.
 */

let standardCache: readonly SensorDefinition[] | null = null;
let vagCache: readonly SensorDefinition[] | null = null;
let indexCache: ReadonlyMap<string, SensorDefinition> | null = null;

function summarizeZodError(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

/** The 18 standard OBD-II Mode 01 PIDs (FR2). */
export function loadStandardCatalog(): readonly SensorDefinition[] {
  if (!standardCache) {
    const result = obdStandardCatalogSchema.safeParse(obdStandardCatalogJson);
    if (!result.success) {
      throw new InvalidFormulaConfigError(`obd_standard_catalog: ${summarizeZodError(result.error)}`);
    }
    standardCache = result.data;
  }
  return standardCache;
}

/** The curated VAG catalog (FR3), in file order (IDE00193 first). */
export function loadVagCatalog(): readonly SensorDefinition[] {
  if (!vagCache) {
    const result = vagDidCatalogSchema.safeParse(vagDidCatalogJson);
    if (!result.success) {
      throw new InvalidFormulaConfigError(`vag_did_catalog: ${summarizeZodError(result.error)}`);
    }
    vagCache = result.data;
  }
  return vagCache;
}

/** Cross-reference index 'kind:code' → definition, over BOTH catalogs (FR4). */
export function catalogIndex(): ReadonlyMap<string, SensorDefinition> {
  if (!indexCache) {
    const all = [...loadStandardCatalog(), ...loadVagCatalog()];
    indexCache = new Map(all.map((def): [string, SensorDefinition] => [sensorKey(def.kind, def.code), def]));
  }
  return indexCache;
}

/**
 * Bridge to the existing ODX pattern: catalog definition → ODXFormula that
 * ODXTranslator/formulaStrategies already know how to execute (OCP, zero rewrites).
 */
export function toOdxFormula(def: SensorDefinition): ODXFormula {
  if (def.decode.type === 'BITFIELD') {
    return { name: def.name, type: 'BITFIELD', bitPosition: def.decode.bitPosition, unit: def.unit };
  }
  if (def.min === undefined || def.max === undefined) {
    throw new InvalidFormulaConfigError(`entry ${def.kind}:${def.code} lacks min/max for its normalRange`);
  }
  const normalRange = { min: def.min, max: def.max };
  if (def.decode.type === 'LINEAR') {
    return { name: def.name, type: 'LINEAR', scale: def.decode.scale, offset: def.decode.offset, unit: def.unit, normalRange };
  }
  return {
    name: def.name,
    type: 'BYTES_LINEAR',
    bytes: def.decode.bytes,
    mul: def.decode.mul,
    div: def.decode.div,
    offset: def.decode.offset,
    unit: def.unit,
    normalRange
  };
}
```

TS note: the `import ... from '...json'` with `resolveJsonModule` types the JSON as a literal structure; `safeParse` revalidates it and returns the Zod type — `result.data` is assignable to `SensorDefinition[]` because the schemas replicate the interface (the `kind`/`source`/`vizKind` literals fit in the unions). If `tsc` complained about the assignment `standardCache = result.data`, the normative way to resolve it is `standardCache = result.data satisfies readonly SensorDefinition[]` — NEVER an `as` that hides a shape divergence.

### 6.3 `packages/mobile/src/infrastructure/odx_formula_loader.ts` (REWRITTEN — complete code)

```ts
import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

/**
 * SPEC 0032: odx_formulas.json migrated to vag_did_catalog.json (single source of
 * truth). This loader keeps its EXACT contract — same keys
 * ('IDE00193'...) and same ODXFormula shapes — deriving it from the VAG catalog,
 * so that sensor_reader.ts/ODXTranslator keep working without changes.
 * It still fails fast to InvalidFormulaConfigError (from loadVagCatalog).
 */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  return new Map(loadVagCatalog().map((def): [string, ODXFormula] => [def.odxId ?? def.code, toOdxFormula(def)]));
}
```

**And `packages/mobile/src/infrastructure/odx_formulas.json` is DELETED** (grep evidence §9: its only importer was this loader).

### 6.4 `packages/mobile/src/lib/identify_codes.ts`

```ts
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { codeLabel } from '@/lib/discovered_code_view';

/** Common fields of an identified entry (FR4). */
export interface IdentifiedSensorBase {
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** Existing technical label: 'PID 0C' / 'IDE0093' (codeLabel). */
  readonly label: string;
  readonly payloadLength: number;
  readonly sampleBytes: readonly number[];
}

export interface IdentifiedKnownSensor extends IdentifiedSensorBase {
  readonly identified: true;
  readonly definition: SensorDefinition;
}

export interface UnidentifiedSensor extends IdentifiedSensorBase {
  readonly identified: false;
}

export type IdentifiedSensor = IdentifiedKnownSensor | UnidentifiedSensor;

/**
 * Cross-references the discovered codes against the bundled catalog (FR4).
 * Pure and with no IO: callers pass it the rows from discovery_repository;
 * `index` is injectable for tests (by default, the real catalog's index).
 * Only status 'SUPPORTED' produces an entry; input order is preserved.
 */
export function identifyCodes(
  discovered: readonly DiscoveredCode[],
  index: ReadonlyMap<string, SensorDefinition> = catalogIndex()
): IdentifiedSensor[] {
  const out: IdentifiedSensor[] = [];
  for (const code of discovered) {
    if (code.status !== 'SUPPORTED') {
      continue;
    }
    const base: IdentifiedSensorBase = {
      kind: code.kind,
      code: code.id,
      ecuAddress: code.ecuAddress,
      label: codeLabel(code),
      payloadLength: code.payloadLength ?? 0,
      sampleBytes: code.sampleBytes ?? []
    };
    const definition = index.get(sensorKey(code.kind, code.id));
    out.push(definition ? { ...base, identified: true, definition } : { ...base, identified: false });
  }
  return out;
}
```

---

## 7. Backward-compatible derivatives (FR5) — complete final form

### 7.1 `packages/mobile/src/lib/sensor_catalog.ts` (resulting complete file)

```ts
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';

/**
 * Legacy catalog of scannable sensors (SPEC 0008), since SPEC 0032 DERIVED
 * from the curated VAG catalog (vag_did_catalog.json) — same public shape and same
 * values as the old hardcode, so that SensorMenu/Dashboard/Home and their
 * tests stay intact. The catalog-driven view arrives in SPEC 0034.
 */

/** One scannable sensor: its DID plus the display/plot metadata the UI needs. */
export interface SensorCatalogEntry {
  /** Diagnostic identifier, e.g. 'IDE00193'. */
  did: string;
  /** Human-readable name shown in the menu and dashboard title. */
  name: string;
  /** Unit label, e.g. 'bar', 'mA', 'boolean'. */
  unit: string;
  /** Reading shape: numeric LINEAR (gauge/chart) or boolean BITFIELD (on/off). */
  kind: 'LINEAR' | 'BITFIELD';
  /** Lower plot/gauge bound (LINEAR only; undefined for BITFIELD). */
  min?: number;
  /** Upper plot/gauge bound (LINEAR only; undefined for BITFIELD). */
  max?: number;
}

function toCatalogEntry(def: SensorDefinition): SensorCatalogEntry {
  const did = def.odxId ?? def.code;
  if (def.decode.type === 'BITFIELD') {
    return { did, name: def.name, unit: def.unit, kind: 'BITFIELD' };
  }
  return { did, name: def.name, unit: def.unit, kind: 'LINEAR', min: def.min, max: def.max };
}

/** 1:1 derivative of the VAG catalog (JSON order: IDE00193, IDE00201, IDE00202). */
export const SENSOR_CATALOG: readonly SensorCatalogEntry[] = loadVagCatalog().map(toCatalogEntry);

/** The default sensor a bare DashboardScreen falls back to (D4, backward compat). */
export const DEFAULT_SENSOR: SensorCatalogEntry = SENSOR_CATALOG[0]; // IDE00193
```

`classifyByRange` IS KEPT VERBATIM at the end of the file (doc-comment included, no changes — it is exercised by `sensor_status_by_range.test.ts` and imported by `DashboardScreen`).

### 7.2 `packages/mobile/src/lib/sensor_display_catalog.ts` (normative diff)

It changes ONLY the import header and the block of derived constants; **`VizKind`, `GaugeThreshold`, `DisplayMeta`, `ResolvedDisplayMeta`, `MAX_WIDGETS`, `getDisplayMeta`, `ALL_CATEGORY`, `listCategories`, `filterByCategory`, `PinState`, `pinButtonState`, `PIN_LABELS`, `normalizePinned` stay VERBATIM as they are** (same names, signatures and bodies).

Resulting imports:

```ts
import { SENSOR_CATALOG, type SensorCatalogEntry } from '@/lib/sensor_catalog';
import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
```

`DEFAULT_PINNED` and `DISPLAY_META` become (replacing the current literals; `MAX_WIDGETS = 3` stays declared BEFORE this block as it is now):

```ts
const VAG_DIDS: readonly string[] = loadVagCatalog().map((d) => d.odxId ?? d.code);

export const DEFAULT_PINNED: readonly string[] = VAG_DIDS.slice(0, MAX_WIDGETS);

/**
 * Presentation extras not yet modeled in SensorDefinition (gauge ceiling
 * and thresholds); merged with the category/vizKind/decimals that do derive from the
 * catalog. Values identical to those of the pre-SPEC 0032 hardcode.
 */
const PRESENTATION_EXTRAS: Readonly<Record<string, Pick<DisplayMeta, 'gaugeMax' | 'thresholds'>>> = {
  IDE00193: {
    gaugeMax: 30,
    thresholds: [
      { limit: 18, state: 'ok', text: 'Normal' },
      { limit: 25, state: 'warn', text: 'Elevada' },
      { state: 'danger', text: 'Crítica' }
    ]
  }
};

export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = Object.fromEntries(
  loadVagCatalog().map((def): [string, DisplayMeta] => {
    const key = def.odxId ?? def.code;
    const extras = PRESENTATION_EXTRAS[key] ?? { gaugeMax: null, thresholds: null };
    return [key, { category: def.category, vizKind: def.vizKind, decimals: def.decimals, ...extras }];
  })
);
```

(Mandatory declaration order in the file: `VizKind`/`GaugeThreshold`/`DisplayMeta`/`ResolvedDisplayMeta` → `MAX_WIDGETS` → `VAG_DIDS`/`DEFAULT_PINNED`/`PRESENTATION_EXTRAS`/`DISPLAY_META` → rest verbatim. `def.vizKind` (`SensorVizKind`) is assignable to `VizKind`: identical literal unions.)

**Guaranteed equivalence with the current values** (by the JSON §4): `DEFAULT_PINNED = ['IDE00193','IDE00201','IDE00202']`; `DISPLAY_META` = exactly the current object (IDE00193 gauge/1/30/threshold 18-25; IDE00201 line/0/null/null; IDE00202 boolean/0/null/null; category 'Climatización' for all three).

---

## 8. EXACT test specification (Tests Agent)

Strict-TS rules (lesson §37): zero implicit `any`; `DiscoveredCode` fixtures ALWAYS via `DiscoveredCode.create({...})` (remember the VO's coherence: `SUPPORTED` requires `payloadLength` + `sampleBytes` of that length; `LOCKED`/`NEGATIVE` require `nrc`; the others forbid both). No react-test-renderer nor any render is used (everything is pure headless). All expected values below come from the §5 log.

### 8.1 `src/infrastructure/sensor_catalog_loader.test.ts`

```ts
import { loadStandardCatalog, loadVagCatalog, catalogIndex, toOdxFormula } from './sensor_catalog_loader';

describe('loadStandardCatalog (FR2)', () => {
  it('loads 18 Mode 01 PIDs, all kind PID / source obd_standard with a 2-hex code', () => {
    const catalog = loadStandardCatalog();
    expect(catalog).toHaveLength(18);
    for (const def of catalog) {
      expect(def.kind).toBe('PID');
      expect(def.source).toBe('obd_standard');
      expect(def.code).toMatch(/^[0-9A-F]{2}$/);
    }
  });

  it('includes 0C (Régimen motor, rpm, 2-byte BYTES_LINEAR div 4)', () => {
    const rpm = loadStandardCatalog().find((d) => d.code === '0C');
    expect(rpm?.name).toBe('Régimen motor');
    expect(rpm?.unit).toBe('rpm');
    expect(rpm?.decode).toEqual({ type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 4, offset: 0 });
  });
});

describe('loadVagCatalog (FR3)', () => {
  it('loads the 3 HVAC DIDs in order, with odxId and source vag_curated', () => {
    const catalog = loadVagCatalog();
    expect(catalog.map((d) => d.odxId)).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
    expect(catalog.map((d) => d.code)).toEqual(['0093', '0001', '0002']);
    expect(catalog.every((d) => d.source === 'vag_curated' && d.kind === 'DID')).toBe(true);
    expect(catalog.every((d) => d.category === 'Climatización')).toBe(true);
  });
});

describe('catalogIndex (FR4)', () => {
  it('indexes the 21 sensors by kind:code', () => {
    const index = catalogIndex();
    expect(index.size).toBe(21);
    expect(index.get('PID:0C')?.name).toBe('Régimen motor');
    expect(index.get('DID:0093')?.name).toBe('Presión Refrigerante HVAC');
    expect(index.get('PID:0093')).toBeUndefined();
  });
});

describe('toOdxFormula (bridge to the ODX pattern)', () => {
  it('reproduces EXACTLY the old LINEAR formula of IDE00193', () => {
    const def = loadVagCatalog()[0];
    expect(toOdxFormula(def)).toEqual({
      name: 'Presión Refrigerante HVAC',
      type: 'LINEAR',
      scale: 0.5,
      offset: 0,
      unit: 'bar',
      normalRange: { min: 5, max: 16 }
    });
  });

  it('reproduces EXACTLY the old BITFIELD formula of IDE00202', () => {
    const def = loadVagCatalog()[2];
    expect(toOdxFormula(def)).toEqual({
      name: 'Estado Activación Compresor',
      type: 'BITFIELD',
      bitPosition: 0,
      unit: 'boolean'
    });
  });

  it('maps a standard PID to BYTES_LINEAR with its full range', () => {
    const rpm = loadStandardCatalog().find((d) => d.code === '0C');
    expect(rpm).toBeDefined();
    expect(toOdxFormula(rpm as NonNullable<typeof rpm>)).toEqual({
      name: 'Régimen motor',
      type: 'BYTES_LINEAR',
      bytes: 2,
      mul: 1,
      div: 4,
      offset: 0,
      unit: 'rpm',
      normalRange: { min: 0, max: 16383.75 }
    });
  });
});
```

### 8.2 `src/lib/identify_codes.test.ts` (AC1/AC2/AC3)

Typed fixtures helper (at the start of the file):

```ts
import { Buffer } from 'buffer';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { DiscoveredCodeProps } from '@/core/value_objects/discovered_code';
import { identifyCodes } from './identify_codes';
import type { IdentifiedSensor, IdentifiedKnownSensor } from './identify_codes';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

function supported(kind: DiscoveredCodeProps['kind'], id: string, sampleBytes: number[]): DiscoveredCode {
  return DiscoveredCode.create({
    kind,
    id,
    ecuAddress: '7E0',
    status: 'SUPPORTED',
    payloadLength: sampleBytes.length,
    sampleBytes
  });
}
```

Normative cases (exact describe/it):

- `describe('identifyCodes — AC1 (standard PID)')`
  - `it('identifies PID 0C as Régimen motor (rpm)')`: `const result = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])]);` → `expect(result).toHaveLength(1)`, `expect(result[0].identified).toBe(true)`, and with `const hit = result[0] as IdentifiedKnownSensor;`: `hit.definition.name === 'Régimen motor'`, `hit.definition.unit === 'rpm'`, `hit.label === 'PID 0C'`.
  - `it('the formula of 0C decodes [0x1A, 0xF8] → 1726 rpm (verified oracle)')`: `const hit = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])])[0] as IdentifiedKnownSensor;` `const translator = new ODXTranslator(new Map([['0C', toOdxFormula(hit.definition)]]));` `expect(translator.parse('0C', Buffer.from([0x1a, 0xf8])).value).toBe(1726);`
- `describe('identifyCodes — AC2 (curated VAG DID)')`
  - `it('identifies DID 0093 as the entry equivalent to IDE00193')`: `supported('DID', '0093', [0x18])` → identified true; `definition.odxId === 'IDE00193'`, `name === 'Presión Refrigerante HVAC'`, `unit === 'bar'`, `min === 5`, `max === 16`, `source === 'vag_curated'`.
- `describe('identifyCodes — AC3 (unidentified and unsupported)')`
  - `it('a SUPPORTED code outside the catalog produces an unidentified entry with label and sampleBytes')`: `supported('DID', 'ABCD', [0x01, 0x02])` → `identified === false`, `label === 'IDEABCD'`, `payloadLength === 2`, `sampleBytes` `toEqual([0x01, 0x02])`, and the object has NO `definition` (`expect('definition' in result[0]).toBe(false)`).
  - `it('NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE produce no entry')`: array with the 4 (`NOT_SUPPORTED` and `INCONCLUSIVE` without payload; `LOCKED` with `nrc: 0x33`; `NEGATIVE` with `nrc: 0x22`) → `expect(identifyCodes(codes)).toHaveLength(0)`.
  - `it('preserves input order and accepts an injected index')`: two SUPPORTED (`'0C'` PID and `'ABCD'` DID) with `identifyCodes(codes, new Map<string, SensorDefinition>())` → both `identified === false` in the same order.

### 8.3 `src/lib/standard_pid_decode.test.ts` (AC4 — data-driven, ALL PIDs)

```ts
import { Buffer } from 'buffer';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadStandardCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

interface DecodeCase {
  readonly code: string;
  readonly bytes: readonly number[];
  readonly expected: number;
}

/** Programmatically verified oracles (contract §5 — scratchpad/verify_0032_oracles.js). */
const CASES: readonly DecodeCase[] = [
  { code: '04', bytes: [0xff], expected: 100 },
  { code: '04', bytes: [0x33], expected: 20 },
  { code: '04', bytes: [0x00], expected: 0 },
  { code: '05', bytes: [0x87], expected: 95 },
  { code: '05', bytes: [0x00], expected: -40 },
  { code: '0A', bytes: [0x64], expected: 300 },
  { code: '0A', bytes: [0x00], expected: 0 },
  { code: '0B', bytes: [0x65], expected: 101 },
  { code: '0C', bytes: [0x1a, 0xf8], expected: 1726 },
  { code: '0C', bytes: [0x00, 0x00], expected: 0 },
  { code: '0C', bytes: [0xff, 0xfe], expected: 16383.5 },
  { code: '0D', bytes: [0x78], expected: 120 },
  { code: '0D', bytes: [0x00], expected: 0 },
  { code: '0E', bytes: [0x80], expected: 0 },
  { code: '0E', bytes: [0x9b], expected: 13.5 },
  { code: '0F', bytes: [0x46], expected: 30 },
  { code: '10', bytes: [0x01, 0xf4], expected: 5 },
  { code: '10', bytes: [0x0b, 0xb8], expected: 30 },
  { code: '11', bytes: [0xcc], expected: 80 },
  { code: '11', bytes: [0xff], expected: 100 },
  { code: '1F', bytes: [0x00, 0x3c], expected: 60 },
  { code: '1F', bytes: [0x0e, 0x10], expected: 3600 },
  { code: '21', bytes: [0x01, 0x2c], expected: 300 },
  { code: '2F', bytes: [0x66], expected: 40 },
  { code: '2F', bytes: [0xff], expected: 100 },
  { code: '33', bytes: [0x63], expected: 99 },
  { code: '42', bytes: [0x36, 0xb0], expected: 14 },
  { code: '42', bytes: [0x2e, 0xe0], expected: 12 },
  { code: '46', bytes: [0x51], expected: 41 },
  { code: '5C', bytes: [0x8c], expected: 100 },
  { code: '5E', bytes: [0x00, 0xc8], expected: 10 },
  { code: '5E', bytes: [0x01, 0x2c], expected: 15 }
];

describe('standard catalog decoding (AC4, data-driven)', () => {
  const translator = new ODXTranslator(
    new Map(loadStandardCatalog().map((def): [string, ODXFormula] => [def.code, toOdxFormula(def)]))
  );

  it('the table covers the 18 PIDs of the catalog', () => {
    const covered = new Set(CASES.map((c) => c.code));
    const catalog = new Set(loadStandardCatalog().map((d) => d.code));
    expect([...catalog].sort()).toEqual([...covered].sort());
  });

  for (const c of CASES) {
    it(`PID ${c.code}: [${c.bytes.map((b) => '0x' + b.toString(16)).join(', ')}] → ${c.expected}`, () => {
      expect(translator.parse(c.code, Buffer.from([...c.bytes])).value).toBe(c.expected);
    });
  }
});

describe('derived VAG chain (loadOdxFormulas is equivalent to the old odx_formulas.json)', () => {
  const translator = new ODXTranslator(loadOdxFormulas());

  it('IDE00193: 0x14 → 10 bar and 0x1A → 13 bar', () => {
    expect(translator.parse('IDE00193', Buffer.from([0x14])).value).toBe(10);
    expect(translator.parse('IDE00193', Buffer.from([0x1a])).value).toBe(13);
  });

  it('IDE00201: 0x96 → 150 mA', () => {
    expect(translator.parse('IDE00201', Buffer.from([0x96])).value).toBe(150);
  });

  it('IDE00202: bit 0 → 1 with 0x01 and 0 with 0x02', () => {
    expect(translator.parse('IDE00202', Buffer.from([0x01])).value).toBe(1);
    expect(translator.parse('IDE00202', Buffer.from([0x02])).value).toBe(0);
  });
});
```

### 8.4 `src/infrastructure/odx_formula_strategies.test.ts` (only the new strategy)

```ts
import { Buffer } from 'buffer';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';
import { formulaStrategies } from './odx_formula_strategies';
import type { BytesLinearFormula } from './odx_formula_schema';

const RPM_FORMULA: BytesLinearFormula = {
  name: 'Régimen motor',
  type: 'BYTES_LINEAR',
  bytes: 2,
  mul: 1,
  div: 4,
  offset: 0,
  unit: 'rpm',
  normalRange: { min: 0, max: 16383.75 }
};

describe('applyBytesLinear (BYTES_LINEAR strategy, SPEC 0032)', () => {
  it('decodes big-endian with mul/div/offset: [0x1A, 0xF8] → 1726', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8]))).toBe(1726);
  });

  it('ignores surplus bytes after formula.bytes', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8, 0xff]))).toBe(1726);
  });

  it('throws InvalidSensorDataError if fewer bytes than required arrive', () => {
    expect(() => formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a]))).toThrow(InvalidSensorDataError);
  });
});
```

**WHAT NOT TO TOUCH (Tests)**: no existing `*.test.*` file (list §9), no production file, `jest.config.js` (Dev touches it), snapshots. Do not add UI/screen tests.

---

## 9. Impact on pre-existing tests (grep evidence, lessons §35/§36)

Grep run over ALL of `packages/mobile` for: `sensor_catalog`, `sensor_display_catalog`, `SENSOR_CATALOG`, `DISPLAY_META`, `DEFAULT_PINNED`, `getDisplayMeta`, `sensorNameForCode`, `DEFAULT_SENSOR`, `classifyByRange`, `odx_formulas`, `loadOdxFormulas`, `odx_formula_*`, `ODXTranslator`. Production callers: `widget_store.ts`, `TelemetryWidgetGrid/Card.tsx`, `SensorMenu.tsx`, `navigation/types.ts`, `discovered_code_view.ts`, `SettingsScreen.tsx`, `HomeScreen.tsx`, `DashboardScreen.tsx`, `TelemetryAdvancedScreen.tsx`, `widget_repository.ts`, `sensor_reader.ts` — none is modified; all consume exports whose shape AND values this contract freezes.

| Existing test | Why it stays green (contract guarantee) |
|---|---|
| `lib/sensor_catalog.test.ts` | Derived `SENSOR_CATALOG` = same 3 entries, same order, same fields; BITFIELD without `min`/`max` (§7.1 + JSON §4); `DEFAULT_SENSOR.did === 'IDE00193'` (JSON order) |
| `lib/sensor_status_by_range.test.ts` | `classifyByRange` verbatim, no changes |
| `lib/sensor_display_catalog.test.ts` | `DISPLAY_META`/`DEFAULT_PINNED`/`getDisplayMeta`/`listCategories`/`filterByCategory`/`pinButtonState`/`normalizePinned` with identical values (§7.2) |
| `infrastructure/odx_formula_loader.test.ts` | Identical derived map: size 3, `IDE*` keys, IDE00193 LINEAR scale 0.5, IDE00201 LINEAR scale 1, IDE00202 BITFIELD (§6.3 + toOdxFormula) |
| `services/sensor_reader.test.ts` | `sensor_reader.ts` intact; `loadOdxFormulas()` returns identical shapes → same math (mentions odx_formulas.json only in comments) |
| `lib/discovered_code_view.test.ts` | `discovered_code_view.ts` intact; `SENSOR_CATALOG` with same `did`/`name` |
| `screens/SettingsScreen.test.tsx` | Screen intact; fixture `'0193'` still matches `'IDE00193'` via `endsWith` (best-effort behavior preserved) |
| `screens/HomeScreen.test.tsx`, `DashboardScreen.test.tsx`, `components/SensorMenu.test.tsx` | Consume `SENSOR_CATALOG`/`DEFAULT_SENSOR` with identical values |
| `screens/TelemetryAdvancedScreen.test.tsx`, `components/TelemetryWidgetGrid.test.tsx` (incl. snapshot), `TelemetryWidgetCard` | `CATALOG_DIDS` and `getDisplayMeta` identical; IDE00193 gauge keeps `gaugeMax: 30` + exact thresholds (`PRESENTATION_EXTRAS`) → stable snapshot |
| `store/widget_store.test.ts`, `hooks/usePinnedWidgets.test.tsx`, `services/widget_repository.test.ts` | Identical `DEFAULT_PINNED` |
| `infrastructure/did_codec.test.ts` | `did_codec.ts` intact (and it is the source of the codes `0093/0001/0002` of JSON §4) |
| Rest of the suite (storage, logs, ble, uds, unlisted screens) | Zero intersection with the touched symbols/files (grep without hits) |

**Sole importer of `odx_formulas.json`**: `odx_formula_loader.ts` (grep) → its deletion is safe. **No design of this contract leaves an existing test broken**; if one fails at integration, it is an implementation deviation from the contract, not a design decision.

---

## 10. Risks and mitigations (prescribed upfront, lesson §4)

- **R1 — `0093` vs `0193`**: the SPEC (AC2) and `did_codec.ts` (`IDE00193→[0x00,0x93]`) fix `0093`; but the fixture of `SettingsScreen.test.tsx` uses `'0193'` (matches by `endsWith`, commented there as best-effort). Runtime consequence: a real DID `0093` discovered IS identified by `identifyCodes`, but `sensorNameForCode` (endsWith over `'IDE00193'`) does NOT give it a name in the current Settings screen. **Mitigation**: accepted and documented — `discovered_code_view.ts` is not touched (FR5); the catalog-driven view of SPEC 0034 will replace `sensorNameForCode` with `identifyCodes`. Flagged to the orchestrator in the report.
- **R2 — VAG codes `0001`/`0002`**: come from the `defaultDidMap()` of SPEC 0003 (mocks); not confirmed on hardware. **Mitigation**: choosing the SAME source that the real read uses guarantees app-wide internal consistency (discovery↔identify↔read); review with real hardware (session with a car) and correct only the JSON if they differ (zero code changes, OCP).
- **R3 — Zod validation at module import** (`sensor_catalog.ts` runs `loadVagCatalog()` when imported): a malformed JSON blows up startup. **Mitigation applied upfront**: the JSONs are normative in this contract (copy verbatim), the loaders memoize (one validation per process) and `sensor_catalog_loader.test.ts` + the full suite cover it in headless CI before packaging.
- **R4 — inexact floats**: SAE coefficients as rational `mul/div`; ALL oracles verified exact and stable under the translator's 0.1 rounding (§5) → strict `toBe()`, no `toBeCloseTo`.
- **R5 — TS tuple inference in `new Map(...)`**: annotated return prescribed `(def): [string, ODXFormula] =>` / `(def): [string, SensorDefinition] =>` in all the `map`s that feed a `Map`/`Object.fromEntries` (§6.2, §6.3, §7.2, §8.3).
- **R6 — divergence from `packages/backend`**: the mobile ODX files stop being a verbatim copy of the backend (they already diverged since 0026 in the loader). **Mitigation**: updated comment in `jest.config.js` (§11); the backend is frozen as a historical source, it is not synced backwards.

## 11. `jest.config.js` — only allowed change (comment)

The coverage exclusions do NOT change (nor do the 80% thresholds). Only the comment of the SPEC 0026 block is updated so it does not lie:

```js
    // SPEC 0026: ODX chain copied from packages/backend/src (covered by the
    // backend suite). SPEC 0032 extends schema+strategies with BYTES_LINEAR
    // (no longer verbatim); the extension is exercised directly by
    // odx_formula_strategies.test.ts and the AC4 data-driven suite, so the
    // exclusions below stay. odx_formula_loader.ts is NOT excluded — its own
    // test covers it.
```

Coverage of the new code: `sensor_catalog_loader.ts`, `sensor_catalog_schema.ts`, `identify_codes.ts` and the derivatives ENTER coverage and are covered by the §8 tests + existing suite (Zod error paths/`toOdxFormula` without min/max not exercised are minor branches; the package's current 76-80%+ margin does not depend on them — if the global gate neared 80%, adding an invalid-catalog case via an injected index is NOT valid because the loaders import static JSON: in that case the orchestrator resolves it by exercising `toOdxFormula` with a literal `SensorDefinition` without min/max in `sensor_catalog_loader.test.ts`, which is pure).

## 12. Orchestrator steps (verification)

1. Tests and Dev in parallel (disjoint files per §1). Nobody commits (hard rule: only the orchestrator at the end).
2. Verification (WITHOUT prebuild/APK — this SPEC has ZERO native changes; emulator does not apply):
   - `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` (direct path, lesson §1)
   - `npx tsc --noEmit` in `packages/mobile` (or direct binary `../../node_modules/.bin/tsc.cmd -p packages/mobile`)
   - `jest --coverage` for the real figure of `PROJECT_METADATA.json` (lesson §26) — pass the measured figure to Docs.
   - Backend is NOT touched; its suite is not needed except as routine verification.
3. Confirm effective deletion of `odx_formulas.json` and that `git status` shows no files outside §1.
4. Runtime AC: none — all headless. AC1-AC5 are closed with this suite (Docs may mark all five `[x]` if the suite passes).
