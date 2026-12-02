# CONTRATO DE DISEÑO — SPEC 0032: Catálogo de identificación empaquetado + `identifyCodes()`

**Agente**: Arquitecto (Fable) · **Fecha**: 2026-07-22 · **Consumidores**: Agente Tests y Agente Dev EN PARALELO sobre ficheros disjuntos (`*.test.ts*` vs. producción). Ambos implementan EXACTAMENTE lo aquí prescrito: firmas, nombres, formas de datos y valores oráculo son normativos.

---

## 0. Resumen y decisiones clave

1. **`SensorDefinition`** (interface inmutable, `core/value_objects/sensor_definition.ts`) con `decode: SensorDecodeSpec` — unión discriminada `BYTES_LINEAR` (big-endian N bytes, `raw*mul/div+offset`), `LINEAR` (byte0 `scale/offset`, compatible ODX actual) y `BITFIELD` (`bitPosition`). Los coeficientes SAE se representan como racional `mul/div` (p. ej. `A*100/255` → `mul:100, div:255`) para evitar floats no exactos en JSON.
2. **Dos JSON nuevos en `infrastructure/`**: `obd_standard_catalog.json` (18 PIDs Mode 01, §3) y `vag_did_catalog.json` (3 DIDs HVAC migrados, §4). Entradas autodescriptivas (llevan `kind`/`source` explícitos). Validación Zod fail-fast (`sensor_catalog_schema.ts`) → `InvalidFormulaConfigError` (excepción EXISTENTE, `@/core/exceptions/odx_error` — **cero clases de error nuevas**).
3. **DECISIÓN CLAVE — `odx_formulas.json` DESAPARECE (se borra)**: `odx_formula_loader.ts` se reescribe para DERIVAR el mismo `ReadonlyMap<string, ODXFormula>` (claves `IDE00193`/`IDE00201`/`IDE00202`, formas idénticas byte a byte) desde `vag_did_catalog.json` vía `toOdxFormula()`. `sensor_reader.ts` NO SE TOCA (sigue llamando `loadOdxFormulas()`); `odx_formula_loader.test.ts` sigue verde sin modificarse (§8). Única fuente de verdad, sin duplicación.
4. **OCP sobre el patrón existente**: `odx_formula_schema.ts` gana el tipo `BYTES_LINEAR` y `odx_formula_strategies.ts` la estrategia `applyBytesLinear` (el mapped-type exhaustivo obliga a añadirla o no compila). `odx_translator.ts` NO SE TOCA.
5. **`identifyCodes(discovered, index?)`** en `lib/identify_codes.ts`: pura, cruza `${kind}:${code}` contra el índice del catálogo; solo `SUPPORTED` produce entrada (§6).
6. **Derivados retro-compat** (RF5): `sensor_catalog.ts` y `sensor_display_catalog.ts` conservan TODOS sus exports con formas y VALORES idénticos a los actuales, ahora derivados del catálogo VAG (§7). Ningún test existente se modifica (§9).
7. **Códigos hex VAG**: `0093`/`0001`/`0002` — coherentes con `defaultDidMap()` de `did_codec.ts` (única fuente en el repo de la relación IDE↔bytes: `IDE00193→[0x00,0x93]`, `IDE00201→[0x00,0x01]`, `IDE00202→[0x00,0x02]`) y con CA2 de la SPEC (`0093`). Riesgo documentado en §10-R1/R2.
8. **Todos los oráculos verificados programáticamente** (lección §14): 37 pares bytes→valor + 18 rangos min/max + unicidad de 21 claves — log íntegro en §5.

---

## 1. Ficheros

| Fichero (ruta absoluta bajo `E:\Code\Coche\`) | Acción | Agente |
|---|---|---|
| `packages/mobile/src/core/value_objects/sensor_definition.ts` | NUEVO | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_schema.ts` | NUEVO | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_loader.ts` | NUEVO | Dev |
| `packages/mobile/src/infrastructure/obd_standard_catalog.json` | NUEVO | Dev |
| `packages/mobile/src/infrastructure/vag_did_catalog.json` | NUEVO | Dev |
| `packages/mobile/src/lib/identify_codes.ts` | NUEVO | Dev |
| `packages/mobile/src/infrastructure/odx_formula_schema.ts` | MODIFICADO (añade `BYTES_LINEAR`) | Dev |
| `packages/mobile/src/infrastructure/odx_formula_strategies.ts` | MODIFICADO (añade estrategia) | Dev |
| `packages/mobile/src/infrastructure/odx_formula_loader.ts` | REESCRITO (deriva del catálogo VAG) | Dev |
| `packages/mobile/src/infrastructure/odx_formulas.json` | **BORRADO** | Dev |
| `packages/mobile/src/lib/sensor_catalog.ts` | MODIFICADO (derivado) | Dev |
| `packages/mobile/src/lib/sensor_display_catalog.ts` | MODIFICADO (derivado) | Dev |
| `packages/mobile/jest.config.js` | MODIFICADO (solo comentario, §11) | Dev |
| `packages/mobile/src/infrastructure/sensor_catalog_loader.test.ts` | NUEVO | Tests |
| `packages/mobile/src/lib/identify_codes.test.ts` | NUEVO | Tests |
| `packages/mobile/src/lib/standard_pid_decode.test.ts` | NUEVO (CA4 data-driven) | Tests |
| `packages/mobile/src/infrastructure/odx_formula_strategies.test.ts` | NUEVO (solo BYTES_LINEAR) | Tests |

**NO SE TOCAN** (producción): `sensor_reader.ts`, `odx_translator.ts`, `discovered_code_view.ts`, `discovered_code.ts`, `did_codec.ts`, ninguna pantalla/componente/hook/store. **NO SE TOCA ningún test existente** (lista en §9). **NO SE TOCA nada de `packages/backend`** (su `odx_formulas.json` propio sigue; la copia mobile diverge deliberadamente desde 0026/0032).

---

## 2. Tipos e interfaces completos

### 2.1 `packages/mobile/src/core/value_objects/sensor_definition.ts` (NUEVO — código completo normativo)

```ts
import type { CodeKind } from '@/core/value_objects/discovered_code';

/** Origen de la entrada del catálogo (RF1). */
export type SensorSource = 'obd_standard' | 'vag_curated';

/** Forma de render prevista (misma unión literal que VizKind de sensor_display_catalog). */
export type SensorVizKind = 'line' | 'gauge' | 'boolean';

/** Lineal por bytes estilo SAE J1979: raw = big-endian(bytes) → raw * mul / div + offset. */
export interface BytesLinearDecode {
  readonly type: 'BYTES_LINEAR';
  /** Nº de bytes big-endian esperados (1..4). */
  readonly bytes: number;
  readonly mul: number;
  /** Nunca 0 (validado por el esquema Zod del catálogo). */
  readonly div: number;
  readonly offset: number;
}

/** Lineal 1-byte scale/offset — compatible con las fórmulas ODX LINEAR actuales. */
export interface ScaleOffsetDecode {
  readonly type: 'LINEAR';
  readonly scale: number;
  readonly offset: number;
}

/** Bit aislado del byte 0 — compatible con las fórmulas ODX BITFIELD actuales. */
export interface BitfieldDecode {
  readonly type: 'BITFIELD';
  /** 0..7. */
  readonly bitPosition: number;
}

export type SensorDecodeSpec = BytesLinearDecode | ScaleOffsetDecode | BitfieldDecode;

/**
 * Entrada del catálogo de identificación empaquetado (RF1). `code` usa EXACTAMENTE
 * el formato de DiscoveredCode.id (hex mayúsculas sin 0x: PID 2 chars, DID 4 chars)
 * para que el cruce de identifyCodes sea un lookup directo.
 */
export interface SensorDefinition {
  readonly kind: CodeKind;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly decode: SensorDecodeSpec;
  readonly category: string;
  /** Requeridos salvo decode BITFIELD (el esquema lo fuerza). */
  readonly min?: number;
  readonly max?: number;
  readonly vizKind: SensorVizKind;
  readonly decimals: number;
  readonly source: SensorSource;
  /** Etiqueta ODX legada ('IDE00193') — solo entradas VAG. Clave del mapa de
   * loadOdxFormulas() y `did` de los derivados retro-compat (RF5). */
  readonly odxId?: string;
}

/** Clave canónica de cruce del catálogo: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}
```

### 2.2 `odx_formula_schema.ts` (MODIFICADO — diff normativo)

Añadir tras `lookupFormulaSchema` (nada existente se toca; `odxFormulaFileSchema` SE CONSERVA exportado aunque el loader deje de usarlo):

```ts
// SPEC 0032: lineal por bytes estilo SAE J1979 (raw big-endian de `bytes` bytes
// → raw * mul / div + offset). mul/div racional para coeficientes no exactos
// en binario (p. ej. 100/255).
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

La unión pasa a:

```ts
export const odxFormulaSchema = z.discriminatedUnion('type', [
  linearFormulaSchema,
  bitfieldFormulaSchema,
  lookupFormulaSchema,
  bytesLinearFormulaSchema
]);
```

Y se añade el tipo exportado (junto a los existentes):

```ts
export type BytesLinearFormula = z.infer<typeof bytesLinearFormulaSchema>;
```

### 2.3 `odx_formula_strategies.ts` (MODIFICADO — diff normativo)

Añadir import de `BytesLinearFormula` a la lista existente de `@/infrastructure/odx_formula_schema`, y la función (las 3 estrategias existentes NO se reescriben):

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

Y en el mapa exhaustivo: `BYTES_LINEAR: applyBytesLinear` (si se omite, NO COMPILA — ese es el punto del mapped type). Bytes extra tras `formula.bytes` se ignoran (mismo criterio que el translator documenta para 1 byte).

---

## 3. `obd_standard_catalog.json` — CONTENIDO ÍNTEGRO NORMATIVO

18 PIDs SAE J1979 Mode 01. `min`/`max` = rango completo decodificable (min = decode(0x00…), max = decode(0xFF…)) — verificados en §5. Copiar VERBATIM:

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

## 4. `vag_did_catalog.json` — CONTENIDO ÍNTEGRO NORMATIVO

Migra `odx_formulas.json` (mismos scale/offset/rangos). **El ORDEN es normativo** (IDE00193 primero → `DEFAULT_SENSOR`/`DEFAULT_PINNED` derivados). Copiar VERBATIM:

```json
[
  { "kind": "DID", "code": "0093", "source": "vag_curated", "odxId": "IDE00193", "name": "Presión Refrigerante HVAC", "unit": "bar", "decode": { "type": "LINEAR", "scale": 0.5, "offset": 0 }, "category": "Climatización", "min": 5, "max": 16, "vizKind": "gauge", "decimals": 1 },
  { "kind": "DID", "code": "0001", "source": "vag_curated", "odxId": "IDE00201", "name": "Corriente N280 Compresor", "unit": "mA", "decode": { "type": "LINEAR", "scale": 1, "offset": 0 }, "category": "Climatización", "min": 0, "max": 300, "vizKind": "line", "decimals": 0 },
  { "kind": "DID", "code": "0002", "source": "vag_curated", "odxId": "IDE00202", "name": "Estado Activación Compresor", "unit": "boolean", "decode": { "type": "BITFIELD", "bitPosition": 0 }, "category": "Climatización", "vizKind": "boolean", "decimals": 0 }
]
```

(`IDE00202` sin `min`/`max` a propósito: el derivado `SENSOR_CATALOG` debe dejar ambos `undefined` — lo asserta `sensor_catalog.test.ts`.)

---

## 5. Tabla de fórmulas + oráculos VERIFICADOS PROGRAMÁTICAMENTE

Script: `scratchpad/verify_0032_oracles.js` (node real, no cálculo mental). **Salida íntegra de la ejecución (exit 0)**:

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

**Propiedad adicional verificada**: todo valor esperado es exacto en pasos de 0.1, así que `ODXTranslator` (redondeo a 0.1) devuelve EXACTAMENTE estos valores → los tests usan `toBe()`, nunca `toBeCloseTo()`. (Por eso el vector techo de 0C es `[0xFF,0xFE] → 16383.5` y no `0xFFFF → 16383.75`, que el translator redondearía a 16383.8.)

---

## 6. Producción nueva — código completo normativo

### 6.1 `packages/mobile/src/infrastructure/sensor_catalog_schema.ts`

```ts
import { z } from 'zod';

/**
 * Esquemas Zod del catálogo de identificación empaquetado (SPEC 0032).
 * Mismo criterio fail-fast que odx_formula_schema.ts: un JSON malformado
 * revienta al cargar (InvalidFormulaConfigError vía el loader), no como
 * NaN silencioso en runtime.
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

/** min/max obligatorios salvo BITFIELD (que está acotado a [0,1] por definición). */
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
 * Carga los catálogos de identificación empaquetados por Metro (imports
 * estáticos, sin fs — mismo patrón que el antiguo odx_formula_loader).
 * Valida con Zod y memoiza: el JSON se parsea una única vez por proceso.
 * OCP: añadir un sensor = añadir una entrada JSON, cero cambios de código.
 */

let standardCache: readonly SensorDefinition[] | null = null;
let vagCache: readonly SensorDefinition[] | null = null;
let indexCache: ReadonlyMap<string, SensorDefinition> | null = null;

function summarizeZodError(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

/** Los 18 PIDs estándar OBD-II Mode 01 (RF2). */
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

/** El catálogo VAG curado (RF3), en orden de fichero (IDE00193 primero). */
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

/** Índice de cruce 'kind:code' → definición, sobre AMBOS catálogos (RF4). */
export function catalogIndex(): ReadonlyMap<string, SensorDefinition> {
  if (!indexCache) {
    const all = [...loadStandardCatalog(), ...loadVagCatalog()];
    indexCache = new Map(all.map((def): [string, SensorDefinition] => [sensorKey(def.kind, def.code), def]));
  }
  return indexCache;
}

/**
 * Puente al patrón ODX existente: definición del catálogo → ODXFormula que
 * ODXTranslator/formulaStrategies ya saben ejecutar (OCP, cero reescrituras).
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

Nota TS: el `import ... from '...json'` con `resolveJsonModule` tipa el JSON como estructura literal; `safeParse` lo revalida y devuelve el tipo Zod — `result.data` es asignable a `SensorDefinition[]` porque los esquemas replican la interface (los literales `kind`/`source`/`vizKind` encajan en las uniones). Si `tsc` se quejara de la asignación `standardCache = result.data`, la forma normativa de resolverlo es `standardCache = result.data satisfies readonly SensorDefinition[]` — NUNCA un `as` que oculte divergencia de forma.

### 6.3 `packages/mobile/src/infrastructure/odx_formula_loader.ts` (REESCRITO — código completo)

```ts
import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

/**
 * SPEC 0032: odx_formulas.json migró a vag_did_catalog.json (única fuente de
 * verdad). Este loader conserva su contrato EXACTO — mismas claves
 * ('IDE00193'...) y mismas formas ODXFormula — derivándolo del catálogo VAG,
 * de modo que sensor_reader.ts/ODXTranslator siguen funcionando sin cambios.
 * Sigue fallando-rápido a InvalidFormulaConfigError (desde loadVagCatalog).
 */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  return new Map(loadVagCatalog().map((def): [string, ODXFormula] => [def.odxId ?? def.code, toOdxFormula(def)]));
}
```

**Y se BORRA `packages/mobile/src/infrastructure/odx_formulas.json`** (evidencia grep §9: su único importador era este loader).

### 6.4 `packages/mobile/src/lib/identify_codes.ts`

```ts
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { codeLabel } from '@/lib/discovered_code_view';

/** Campos comunes de una entrada identificada (RF4). */
export interface IdentifiedSensorBase {
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** Etiqueta técnica existente: 'PID 0C' / 'IDE0093' (codeLabel). */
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
 * Cruza los códigos descubiertos contra el catálogo empaquetado (RF4).
 * Pura y sin IO: los llamadores le pasan las filas de discovery_repository;
 * `index` es inyectable para tests (por defecto, el índice del catálogo real).
 * Solo status 'SUPPORTED' produce entrada; el orden de entrada se preserva.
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

## 7. Derivados retro-compat (RF5) — forma final completa

### 7.1 `packages/mobile/src/lib/sensor_catalog.ts` (fichero completo resultante)

```ts
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';

/**
 * Catálogo legado de sensores escaneables (SPEC 0008), desde SPEC 0032 DERIVADO
 * del catálogo VAG curado (vag_did_catalog.json) — misma forma pública y mismos
 * valores que el antiguo hardcode, para que SensorMenu/Dashboard/Home y sus
 * tests sigan intactos. La vista catálogo-dirigida llega en SPEC 0034.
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

/** Derivado 1:1 del catálogo VAG (orden del JSON: IDE00193, IDE00201, IDE00202). */
export const SENSOR_CATALOG: readonly SensorCatalogEntry[] = loadVagCatalog().map(toCatalogEntry);

/** The default sensor a bare DashboardScreen falls back to (D4, retro-compat). */
export const DEFAULT_SENSOR: SensorCatalogEntry = SENSOR_CATALOG[0]; // IDE00193
```

`classifyByRange` SE CONSERVA VERBATIM al final del fichero (doc-comment incluido, sin cambios — lo ejercita `sensor_status_by_range.test.ts` y lo importa `DashboardScreen`).

### 7.2 `packages/mobile/src/lib/sensor_display_catalog.ts` (diff normativo)

Cambia SOLO la cabecera de imports y el bloque de constantes derivadas; **`VizKind`, `GaugeThreshold`, `DisplayMeta`, `ResolvedDisplayMeta`, `MAX_WIDGETS`, `getDisplayMeta`, `ALL_CATEGORY`, `listCategories`, `filterByCategory`, `PinState`, `pinButtonState`, `PIN_LABELS`, `normalizePinned` quedan VERBATIM como están** (mismos nombres, firmas y cuerpos).

Imports resultantes:

```ts
import { SENSOR_CATALOG, type SensorCatalogEntry } from '@/lib/sensor_catalog';
import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
```

`DEFAULT_PINNED` y `DISPLAY_META` pasan a (sustituyendo los literales actuales, `MAX_WIDGETS = 3` se mantiene declarado ANTES de este bloque como ahora):

```ts
const VAG_DIDS: readonly string[] = loadVagCatalog().map((d) => d.odxId ?? d.code);

export const DEFAULT_PINNED: readonly string[] = VAG_DIDS.slice(0, MAX_WIDGETS);

/**
 * Extras de presentación aún no modelados en SensorDefinition (techo de gauge
 * y umbrales); se fusionan con category/vizKind/decimals que sí derivan del
 * catálogo. Valores idénticos a los del hardcode previo a SPEC 0032.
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

(Orden de declaración obligatorio en el fichero: `VizKind`/`GaugeThreshold`/`DisplayMeta`/`ResolvedDisplayMeta` → `MAX_WIDGETS` → `VAG_DIDS`/`DEFAULT_PINNED`/`PRESENTATION_EXTRAS`/`DISPLAY_META` → resto verbatim. `def.vizKind` (`SensorVizKind`) es asignable a `VizKind`: uniones literales idénticas.)

**Equivalencia garantizada con los valores actuales** (por el JSON §4): `DEFAULT_PINNED = ['IDE00193','IDE00201','IDE00202']`; `DISPLAY_META` = exactamente el objeto actual (IDE00193 gauge/1/30/umbral 18-25; IDE00201 line/0/null/null; IDE00202 boolean/0/null/null; categoría 'Climatización' las tres).

---

## 8. Especificación EXACTA de tests (Agente Tests)

Reglas TS-estrictas (lección §37): cero `any` implícito; fixtures `DiscoveredCode` SIEMPRE vía `DiscoveredCode.create({...})` (recuerda la coherencia del VO: `SUPPORTED` exige `payloadLength` + `sampleBytes` de esa longitud; `LOCKED`/`NEGATIVE` exigen `nrc`; los demás prohíben ambos). No se usa react-test-renderer ni render alguno (todo headless puro). Todos los valores esperados de abajo salen del log §5.

### 8.1 `src/infrastructure/sensor_catalog_loader.test.ts`

```ts
import { loadStandardCatalog, loadVagCatalog, catalogIndex, toOdxFormula } from './sensor_catalog_loader';

describe('loadStandardCatalog (RF2)', () => {
  it('carga 18 PIDs Mode 01, todos kind PID / source obd_standard con code 2-hex', () => {
    const catalog = loadStandardCatalog();
    expect(catalog).toHaveLength(18);
    for (const def of catalog) {
      expect(def.kind).toBe('PID');
      expect(def.source).toBe('obd_standard');
      expect(def.code).toMatch(/^[0-9A-F]{2}$/);
    }
  });

  it('incluye 0C (Régimen motor, rpm, BYTES_LINEAR de 2 bytes div 4)', () => {
    const rpm = loadStandardCatalog().find((d) => d.code === '0C');
    expect(rpm?.name).toBe('Régimen motor');
    expect(rpm?.unit).toBe('rpm');
    expect(rpm?.decode).toEqual({ type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 4, offset: 0 });
  });
});

describe('loadVagCatalog (RF3)', () => {
  it('carga los 3 DIDs HVAC en orden, con odxId y source vag_curated', () => {
    const catalog = loadVagCatalog();
    expect(catalog.map((d) => d.odxId)).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
    expect(catalog.map((d) => d.code)).toEqual(['0093', '0001', '0002']);
    expect(catalog.every((d) => d.source === 'vag_curated' && d.kind === 'DID')).toBe(true);
    expect(catalog.every((d) => d.category === 'Climatización')).toBe(true);
  });
});

describe('catalogIndex (RF4)', () => {
  it('indexa los 21 sensores por kind:code', () => {
    const index = catalogIndex();
    expect(index.size).toBe(21);
    expect(index.get('PID:0C')?.name).toBe('Régimen motor');
    expect(index.get('DID:0093')?.name).toBe('Presión Refrigerante HVAC');
    expect(index.get('PID:0093')).toBeUndefined();
  });
});

describe('toOdxFormula (puente al patrón ODX)', () => {
  it('reproduce EXACTAMENTE la antigua fórmula LINEAR de IDE00193', () => {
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

  it('reproduce EXACTAMENTE la antigua fórmula BITFIELD de IDE00202', () => {
    const def = loadVagCatalog()[2];
    expect(toOdxFormula(def)).toEqual({
      name: 'Estado Activación Compresor',
      type: 'BITFIELD',
      bitPosition: 0,
      unit: 'boolean'
    });
  });

  it('mapea un PID estándar a BYTES_LINEAR con su rango completo', () => {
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

### 8.2 `src/lib/identify_codes.test.ts` (CA1/CA2/CA3)

Fixtures helper tipado (al inicio del fichero):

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

Casos normativos (describe/it exactos):

- `describe('identifyCodes — CA1 (PID estándar)')`
  - `it('identifica PID 0C como Régimen motor (rpm)')`: `const result = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])]);` → `expect(result).toHaveLength(1)`, `expect(result[0].identified).toBe(true)`, y con `const hit = result[0] as IdentifiedKnownSensor;`: `hit.definition.name === 'Régimen motor'`, `hit.definition.unit === 'rpm'`, `hit.label === 'PID 0C'`.
  - `it('la fórmula de 0C decodifica [0x1A, 0xF8] → 1726 rpm (oráculo verificado)')`: `const hit = identifyCodes([supported('PID', '0C', [0x1a, 0xf8])])[0] as IdentifiedKnownSensor;` `const translator = new ODXTranslator(new Map([['0C', toOdxFormula(hit.definition)]]));` `expect(translator.parse('0C', Buffer.from([0x1a, 0xf8])).value).toBe(1726);`
- `describe('identifyCodes — CA2 (DID VAG curado)')`
  - `it('identifica DID 0093 como la entrada equivalente a IDE00193')`: `supported('DID', '0093', [0x18])` → identified true; `definition.odxId === 'IDE00193'`, `name === 'Presión Refrigerante HVAC'`, `unit === 'bar'`, `min === 5`, `max === 16`, `source === 'vag_curated'`.
- `describe('identifyCodes — CA3 (no identificados y no soportados)')`
  - `it('un SUPPORTED fuera de catálogo produce entrada unidentified con etiqueta y sampleBytes')`: `supported('DID', 'ABCD', [0x01, 0x02])` → `identified === false`, `label === 'IDEABCD'`, `payloadLength === 2`, `sampleBytes` `toEqual([0x01, 0x02])`, y el objeto NO tiene `definition` (`expect('definition' in result[0]).toBe(false)`).
  - `it('NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE no producen entrada')`: array con los 4 (`NOT_SUPPORTED` e `INCONCLUSIVE` sin payload; `LOCKED` con `nrc: 0x33`; `NEGATIVE` con `nrc: 0x22`) → `expect(identifyCodes(codes)).toHaveLength(0)`.
  - `it('preserva el orden de entrada y acepta un índice inyectado')`: dos SUPPORTED (`'0C'` PID y `'ABCD'` DID) con `identifyCodes(codes, new Map<string, SensorDefinition>())` → ambos `identified === false` en el mismo orden.

### 8.3 `src/lib/standard_pid_decode.test.ts` (CA4 — data-driven, TODOS los PIDs)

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

/** Oráculos verificados programáticamente (contrato §5 — scratchpad/verify_0032_oracles.js). */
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

describe('decodificación del catálogo estándar (CA4, data-driven)', () => {
  const translator = new ODXTranslator(
    new Map(loadStandardCatalog().map((def): [string, ODXFormula] => [def.code, toOdxFormula(def)]))
  );

  it('la tabla cubre los 18 PIDs del catálogo', () => {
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

describe('cadena VAG derivada (loadOdxFormulas equivale al antiguo odx_formulas.json)', () => {
  const translator = new ODXTranslator(loadOdxFormulas());

  it('IDE00193: 0x14 → 10 bar y 0x1A → 13 bar', () => {
    expect(translator.parse('IDE00193', Buffer.from([0x14])).value).toBe(10);
    expect(translator.parse('IDE00193', Buffer.from([0x1a])).value).toBe(13);
  });

  it('IDE00201: 0x96 → 150 mA', () => {
    expect(translator.parse('IDE00201', Buffer.from([0x96])).value).toBe(150);
  });

  it('IDE00202: bit 0 → 1 con 0x01 y 0 con 0x02', () => {
    expect(translator.parse('IDE00202', Buffer.from([0x01])).value).toBe(1);
    expect(translator.parse('IDE00202', Buffer.from([0x02])).value).toBe(0);
  });
});
```

### 8.4 `src/infrastructure/odx_formula_strategies.test.ts` (solo la estrategia nueva)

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

describe('applyBytesLinear (estrategia BYTES_LINEAR, SPEC 0032)', () => {
  it('decodifica big-endian con mul/div/offset: [0x1A, 0xF8] → 1726', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8]))).toBe(1726);
  });

  it('ignora bytes sobrantes tras formula.bytes', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8, 0xff]))).toBe(1726);
  });

  it('lanza InvalidSensorDataError si llegan menos bytes de los requeridos', () => {
    expect(() => formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a]))).toThrow(InvalidSensorDataError);
  });
});
```

**QUÉ NO TOCAR (Tests)**: ningún fichero `*.test.*` existente (lista §9), ningún fichero de producción, `jest.config.js` (lo toca Dev), snapshots. No añadir tests de UI/pantallas.

---

## 9. Impacto en tests preexistentes (evidencia grep, lecciones §35/§36)

Grep ejecutado sobre TODO `packages/mobile` para: `sensor_catalog`, `sensor_display_catalog`, `SENSOR_CATALOG`, `DISPLAY_META`, `DEFAULT_PINNED`, `getDisplayMeta`, `sensorNameForCode`, `DEFAULT_SENSOR`, `classifyByRange`, `odx_formulas`, `loadOdxFormulas`, `odx_formula_*`, `ODXTranslator`. Llamadores de producción: `widget_store.ts`, `TelemetryWidgetGrid/Card.tsx`, `SensorMenu.tsx`, `navigation/types.ts`, `discovered_code_view.ts`, `SettingsScreen.tsx`, `HomeScreen.tsx`, `DashboardScreen.tsx`, `TelemetryAdvancedScreen.tsx`, `widget_repository.ts`, `sensor_reader.ts` — ninguno se modifica; todos consumen exports cuya forma Y valores este contrato congela.

| Test existente | Por qué queda verde (garantía del contrato) |
|---|---|
| `lib/sensor_catalog.test.ts` | `SENSOR_CATALOG` derivado = mismas 3 entradas, mismo orden, mismos campos; BITFIELD sin `min`/`max` (§7.1 + JSON §4); `DEFAULT_SENSOR.did === 'IDE00193'` (orden del JSON) |
| `lib/sensor_status_by_range.test.ts` | `classifyByRange` verbatim, sin cambios |
| `lib/sensor_display_catalog.test.ts` | `DISPLAY_META`/`DEFAULT_PINNED`/`getDisplayMeta`/`listCategories`/`filterByCategory`/`pinButtonState`/`normalizePinned` con valores idénticos (§7.2) |
| `infrastructure/odx_formula_loader.test.ts` | Mapa derivado idéntico: size 3, claves `IDE*`, IDE00193 LINEAR scale 0.5, IDE00201 LINEAR scale 1, IDE00202 BITFIELD (§6.3 + toOdxFormula) |
| `services/sensor_reader.test.ts` | `sensor_reader.ts` intacto; `loadOdxFormulas()` devuelve formas idénticas → misma matemática (menciona odx_formulas.json solo en comentarios) |
| `lib/discovered_code_view.test.ts` | `discovered_code_view.ts` intacto; `SENSOR_CATALOG` con mismos `did`/`name` |
| `screens/SettingsScreen.test.tsx` | Pantalla intacta; fixture `'0193'` sigue casando con `'IDE00193'` vía `endsWith` (comportamiento best-effort conservado) |
| `screens/HomeScreen.test.tsx`, `DashboardScreen.test.tsx`, `components/SensorMenu.test.tsx` | Consumen `SENSOR_CATALOG`/`DEFAULT_SENSOR` con valores idénticos |
| `screens/TelemetryAdvancedScreen.test.tsx`, `components/TelemetryWidgetGrid.test.tsx` (incl. snapshot), `TelemetryWidgetCard` | `CATALOG_DIDS` y `getDisplayMeta` idénticos; gauge de IDE00193 conserva `gaugeMax: 30` + umbrales exactos (`PRESENTATION_EXTRAS`) → snapshot estable |
| `store/widget_store.test.ts`, `hooks/usePinnedWidgets.test.tsx`, `services/widget_repository.test.ts` | `DEFAULT_PINNED` idéntico |
| `infrastructure/did_codec.test.ts` | `did_codec.ts` intacto (y es la fuente de los codes `0093/0001/0002` del JSON §4) |
| Resto de la suite (storage, logs, ble, uds, screens no listadas) | Cero intersección con los símbolos/ficheros tocados (grep sin hits) |

**Único importador de `odx_formulas.json`**: `odx_formula_loader.ts` (grep) → su borrado es seguro. **Ningún diseño de este contrato deja un test existente roto**; si en integración alguno falla, es desviación de implementación respecto al contrato, no decisión de diseño.

---

## 10. Riesgos y mitigaciones (prescritas de entrada, lección §4)

- **R1 — `0093` vs `0193`**: la SPEC (CA2) y `did_codec.ts` (`IDE00193→[0x00,0x93]`) fijan `0093`; pero el fixture de `SettingsScreen.test.tsx` usa `'0193'` (casa por `endsWith`, comentado allí como best-effort). Consecuencia runtime: un DID real `0093` descubierto SÍ lo identifica `identifyCodes`, pero `sensorNameForCode` (endsWith sobre `'IDE00193'`) NO le pone nombre en la pantalla actual de Settings. **Mitigación**: aceptado y documentado — `discovered_code_view.ts` no se toca (RF5); la vista catálogo-dirigida de SPEC 0034 sustituirá `sensorNameForCode` por `identifyCodes`. Señalado al orquestador en el informe.
- **R2 — codes VAG `0001`/`0002`**: provienen del `defaultDidMap()` de SPEC 0003 (mocks); no confirmados en hardware. **Mitigación**: elegir la MISMA fuente que usa la lectura real garantiza coherencia interna app-completa (discovery↔identify↔read); revisar con hardware real (sesión con coche) y corregir solo el JSON si difieren (cero cambios de código, OCP).
- **R3 — validación Zod en import de módulo** (`sensor_catalog.ts` ejecuta `loadVagCatalog()` al importarse): un JSON malformado revienta el arranque. **Mitigación aplicada de entrada**: los JSON son normativos en este contrato (copiar verbatim), los loaders memoizan (una validación por proceso) y `sensor_catalog_loader.test.ts` + suite completa lo cubren en CI headless antes de empaquetar.
- **R4 — floats no exactos**: coeficientes SAE como racional `mul/div`; TODOS los oráculos verificados exactos y estables bajo el redondeo 0.1 del translator (§5) → `toBe()` estricto, sin `toBeCloseTo`.
- **R5 — inferencia TS de tuplas en `new Map(...)`**: prescrito el retorno anotado `(def): [string, ODXFormula] =>` / `(def): [string, SensorDefinition] =>` en todos los `map` que alimentan un `Map`/`Object.fromEntries` (§6.2, §6.3, §7.2, §8.3).
- **R6 — divergencia con `packages/backend`**: los ficheros ODX mobile dejan de ser copia verbatim del backend (ya divergían desde 0026 en el loader). **Mitigación**: comentario actualizado en `jest.config.js` (§11); el backend está congelado como fuente histórica, no se sincroniza hacia atrás.

## 11. `jest.config.js` — único cambio permitido (comentario)

Las exclusiones de cobertura NO cambian (los umbrales 80% tampoco). Solo se actualiza el comentario del bloque SPEC 0026 para que no mienta:

```js
    // SPEC 0026: ODX chain copied from packages/backend/src (covered by the
    // backend suite). SPEC 0032 extends schema+strategies with BYTES_LINEAR
    // (no longer verbatim); the extension is exercised directly by
    // odx_formula_strategies.test.ts and the CA4 data-driven suite, so the
    // exclusions below stay. odx_formula_loader.ts is NOT excluded — its own
    // test covers it.
```

Cobertura de lo nuevo: `sensor_catalog_loader.ts`, `sensor_catalog_schema.ts`, `identify_codes.ts` y los derivados ENTRAN en cobertura y quedan cubiertos por los tests de §8 + suite existente (rutas de error Zod/`toOdxFormula` sin min/max no ejercitadas son ramas menores; el margen actual 76-80%+ del paquete no depende de ellas — si el gate global rozara 80%, añadir un caso de catálogo inválido vía índice inyectado NO es válido porque los loaders importan JSON estático: en ese caso el orquestador lo resuelve ejercitando `toOdxFormula` con una `SensorDefinition` literal sin min/max en `sensor_catalog_loader.test.ts`, que sí es puro).

## 12. Pasos del orquestador (verificación)

1. Tests y Dev en paralelo (ficheros disjuntos según §1). Nadie comitea (regla dura: solo el orquestador al final).
2. Verificación (SIN prebuild/APK — esta SPEC tiene CERO cambios nativos; no aplica emulador):
   - `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` (ruta directa, lección §1)
   - `npx tsc --noEmit` en `packages/mobile` (o binario directo `../../node_modules/.bin/tsc.cmd -p packages/mobile`)
   - `jest --coverage` para el dato real de `PROJECT_METADATA.json` (lección §26) — pasar la cifra medida a Docs.
   - Backend NO se toca; no hace falta su suite salvo verificación rutinaria.
3. Confirmar borrado efectivo de `odx_formulas.json` y que `git status` no muestre ficheros fuera de §1.
4. CA runtime: ninguna — todo headless. CA1-CA5 se cierran con esta suite (Docs puede marcar `[x]` las cinco si la suite pasa).
