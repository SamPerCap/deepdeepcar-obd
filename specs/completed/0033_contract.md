# CONTRATO DE DISEÑO — SPEC 0033: Lectura viva generalizada (PIDs Mode 01 + DIDs UDS por catálogo)

**Agente**: Arquitecto · **Fecha**: 2026-07-22 · **Consumidores**: Agente Tests y Agente Dev EN PARALELO sobre ficheros disjuntos (`*.test.ts*` vs. producción). Firmas, nombres, formas de datos, mensajes de error citados y valores oráculo son NORMATIVOS: ambos agentes implementan exactamente esto.

---

## 0. Resumen y decisiones clave

1. **DECISIÓN DTO (RF2) — se CONSERVA el campo `did`** de `SensorReadingResponseDTO` (rename descartado): el grep de consumidores (§7) muestra `reading.did` embebido en `storage.ts` (persistencia SQLite), `DashboardScreen`, `useSensorHistory`, 4 ficheros de test con `toEqual` exacto y el propio hook. Semántica normativa del campo:
   - `readSensor(did)` → `did` = el string de entrada, sin cambios (p. ej. `'IDE00193'`).
   - `readCode(ref)` con entrada de catálogo VAG (tiene `odxId`) → `did = def.odxId` (`'IDE00193'`): CA2 da igualdad profunda con `readSensor` y la historia SQLite del mismo sensor físico no se bifurca.
   - `readCode(ref)` resto (PIDs identificados y raws) → `did` = ref canónica `'PID:0C'` / `'DID:ABCD'`.
2. **RF4 (raw)**: `SensorReadingResponseDTO` gana el campo **opcional** `rawHex?: string` (cambio ADITIVO en `packages/shared/src/dto.ts`; cero impacto en consumidores existentes — es opcional y solo lo emiten lecturas raw). Forma raw normativa: `{ did, value: <longitud payload en bytes>, unit: '', withinRange: true, range: [0, 0], rawHex: <hex mayúsculas> }`.
3. **VERIFICACIÓN NFR CONCURRENCIA (obligatoria por SPEC) — el stack SÍ corrompe con `send()` concurrentes** (evidencia §2): `ReactNativeBleBytePipe` tiene UN solo slot `pendingChunk` sin cola; dos `writeAndRead` solapados ⇒ el segundo pisa el handler del primero (el segundo puede **resolver con los bytes de la respuesta del primero** = valor cruzado) y el timeout del primero hace `pendingChunk = undefined` matando al segundo. **Mitigación prescrita y aplicada de entrada (lección §4), en dos capas SIN tocar transporte**: (a) mutex de promesas a nivel de módulo en `sensor_reader.ts` (`enqueue()`) envolviendo TODA operación de transporte de `readSensor`/`readCode` — protege también el solape entre hooks montados a la vez (HomeScreen + TelemetryAdvancedScreen en el stack de navegación) y con `DashboardScreen.readSensor` (500ms); (b) el tick de `useLiveReadings` pasa a secuencial (`for`-await) con guard `inFlight` que salta ticks si el anterior sigue en vuelo — evita crecimiento sin límite de la cola.
4. **Punto de entrada (RF3)**: `readCode(ref: CodeRef)` con `CodeRef = { kind: 'PID'|'DID', code }` + `readCodeByRef(refString)` (default del hook): parsea `'PID:0C'`/`'DID:0093'` → `readCode`; cualquier otro string (p. ej. `'IDE00193'`) → `readSensor` legado. **`readSensor` se mantiene con contrato EXACTO actual** (sus llamadores `DashboardScreen.tsx:103` y tests siguen intactos); las pantallas NO se tocan (UI = SPEC 0034).
5. **Camino DID**: catálogo VAG (con `odxId`) → `session.handler.readDataByIdentifier(odxId)` (mismo camino que hoy: timeout+retry+echo del `UDSHandler`). DID raw fuera de catálogo → **UDS 0x22 crudo vía `connector.send([0x22, hi, lo])`** (el `MapDidCodec` del handler solo conoce 3 DIDs — `did_codec.ts:5-11` — y lanzaría `UnknownDidError`; el gap ya está documentado en `uds_did_scanner.ts:22-28`). Los bytes del DID raw SÍ son derivables (`'ABCD'` → `[0xAB,0xCD]`: el id de discovery ES el hex de los 2 bytes).
6. **Camino PID**: `connector.send([0x01, pid])` (mismo camino que `ObdPidScanner`, `obd_pid_scanner.ts:24`), validación de eco `0x41 + pid` y ≥1 data byte en módulo nuevo puro `infrastructure/raw_read_codec.ts`. **Decisión DRY: `obd_pid_scanner.ts` NO se refactoriza en este ciclo** — su validación exige ≥4 data bytes (máscaras de soporte, semántica distinta), está excluido de cobertura como copia verbatim del backend (jest.config.js:45) y no tiene test propio en mobile; tocarlo es riesgo sin beneficio. Anotado como limpieza futura opcional.
7. **Decodificación**: traductor memoizado a nivel de módulo sobre TODO `catalogIndex()` (SPEC 0032) — `Map<sensorKey, toOdxFormula(def)>` → `ODXTranslator` existente (cero fórmulas hardcodeadas en el lector, DI vía catálogo). **Cero clases de error nuevas**: `ProtocolError` (eco/longitud Mode 01 y 0x22 raw), `Elm327Error` (NO DATA, la lanza el propio `connector.send`), `UDSNegativeResponseError` (0x7F en raw DID), `InvalidSensorDataError` (payload corto para la fórmula), `NoActiveSessionError` (existente, se conserva). El hook mapea cualquier rechazo a `null` (CA3/CA4).
8. **Oráculos verificados programáticamente** (lección §14): 19 checks con node real, log íntegro en §5. Nivel de mock normativo para Tests: **`session.connector.send` / `session.handler.readDataByIdentifier` con Buffers UDS YA decodificados** — `connector.send()` devuelve `decodeElm327ToUds(ascii)` (elm327_device_connector.ts:59-66), NUNCA líneas ASCII (un fixture ASCII a ese nivel daría verde falso).

---

## 1. Ficheros

| Fichero (bajo `E:\Code\Coche\`) | Acción | Agente |
|---|---|---|
| `packages/shared/src/dto.ts` | MODIFICADO (añade `rawHex?` opcional, §4.1) | Dev |
| `packages/mobile/src/infrastructure/raw_read_codec.ts` | NUEVO (§4.2) | Dev |
| `packages/mobile/src/services/sensor_reader.ts` | REESCRITO (§4.3) | Dev |
| `packages/mobile/src/hooks/useLiveReadings.ts` | REESCRITO (§4.4) | Dev |
| `packages/mobile/src/infrastructure/raw_read_codec.test.ts` | NUEVO (§6.1) | Tests |
| `packages/mobile/src/services/read_code.test.ts` | NUEVO (§6.2) | Tests |
| `packages/mobile/src/hooks/useLiveReadings.refs.test.ts` | NUEVO (§6.3) | Tests |

**NO SE TOCAN** (producción): `obd_pid_scanner.ts` (decisión §0.6), `uds_did_scanner.ts`, `elm327_device_connector.ts`, `elm327_codec.ts`, `react_native_ble_byte_pipe.ts`, `uds_handler.ts`, `did_codec.ts`, `odx_translator.ts`, `sensor_catalog_loader.ts` y JSONs de catálogo, `connection_session.ts`, `vgate_stack.ts`, `device_store.ts`, ninguna pantalla/componente/store, nada de `packages/backend`. **NO SE MODIFICA NINGÚN test existente** (evidencia y razonamiento en §7). `jest.config.js` NO cambia: `raw_read_codec.ts` es código nuevo (no copia backend) y queda BAJO cobertura con test propio.

---

## 2. Evidencia de la verificación de concurrencia (NFR)

Camino real de `useLiveReadings` hoy: N lecturas por tick lanzadas en paralelo (`useLiveReadings.ts:40-46`) → `readSensor` → `UDSHandler.sendWithTimeout` → `Elm327DeviceConnector.send` (SIN cola: `elm327_device_connector.ts:59-66` es write-then-read directo) → `ReactNativeBleBytePipe.writeAndRead`:

- `react_native_ble_byte_pipe.ts:40` — `private pendingChunk: ((chunk: Buffer) => void) | undefined;` → **un único slot, sin cola**.
- `:127` — `this.pendingChunk = (chunk) => {...}` → la 2ª llamada concurrente **sobrescribe** el handler de la 1ª: los chunks de la respuesta de la petición A los acumula el handler de B ⇒ **B resuelve con los bytes de A** (valor cruzado silencioso: RPM mostrado como velocidad).
- `:122-125` — el timeout de A ejecuta `this.pendingChunk = undefined` incondicional ⇒ **mata también el handler de B** ⇒ B muere por timeout aunque su respuesta llegue.
- El doc-comment `:29` («At most one writeAndRead in flight — ELM327 is strict request/response») es un CONTRATO del llamador que hoy nadie hace cumplir.

**Conclusión normativa**: serializar es OBLIGATORIO y se implementa en este ciclo tal cual §0.3 (mutex en `sensor_reader.ts` + tick secuencial con guard). El transporte no se toca (NFR). La cola queda acotada: cada operación está limitada por `writeTimeoutMs` 3s (pipe) o `timeoutMs` 1s×2 intentos (UDSHandler), y el guard `inFlight` impide encolar ticks nuevos sobre uno atascado.

---

## 3. Tipos y firmas (superficie pública nueva/cambiada)

```ts
// sensor_reader.ts
export class NoActiveSessionError extends Error { constructor(); }        // SIN CAMBIOS
export interface CodeRef { readonly kind: CodeKind; readonly code: string; }
export function refKey(ref: CodeRef): string;                             // 'PID:0C' / 'DID:0093'
export function parseRefString(ref: string): CodeRef | null;              // no-match ⇒ null (legado)
export function readCode(ref: CodeRef): Promise<SensorReadingResponseDTO>;
export function readCodeByRef(ref: string): Promise<SensorReadingResponseDTO>;
export function readSensor(did: string): Promise<SensorReadingResponseDTO>; // contrato EXACTO actual

// raw_read_codec.ts (puro, sin estado)
export function buildMode01Request(pid: number): Buffer;                  // [0x01, pid]
export function parseMode01Response(resp: Buffer, pid: number): Buffer;   // data bytes; ProtocolError
export function didToBytes(code: string): readonly [number, number];      // 'ABCD' → [0xAB, 0xCD]
export function buildUdsReadRequest(hi: number, lo: number): Buffer;      // [0x22, hi, lo]
export function parseUdsReadResponse(resp: Buffer, hi: number, lo: number): Buffer; // payload; UDSNegativeResponseError | ProtocolError

// useLiveReadings.ts — misma aridad/tipos; solo cambian nombre de parámetro, default y semántica interna del tick
export function useLiveReadings(
  refs: readonly string[],
  intervalMs?: number,                                                    // default 1000
  read?: (ref: string) => Promise<SensorReadingResponseDTO>               // default readCodeByRef
): LiveReadingsState;
```

---

## 4. Código normativo completo de producción (Agente Dev)

### 4.1 `packages/shared/src/dto.ts` — diff (solo se toca `SensorReadingResponseDTO`)

```ts
export interface SensorReadingResponseDTO {
  did: string;
  value: number;
  unit: string;
  withinRange: boolean;
  range: [number, number];
  /**
   * SPEC 0033 (RF4): payload hex crudo (mayúsculas, sin separadores) para
   * códigos SUPPORTED sin entrada de catálogo. Presente SOLO en lecturas raw
   * (en ellas value = longitud del payload en bytes, unit = '', range = [0, 0]).
   */
  rawHex?: string;
}
```

(Aditivo y opcional: backend y todos los literales existentes siguen compilando sin cambios. `shared` resuelve por fuente — `"main": "src/index.ts"` — sin build.)

### 4.2 `packages/mobile/src/infrastructure/raw_read_codec.ts` (NUEVO — fichero íntegro)

```ts
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';

/**
 * Codec puro de lecturas crudas sobre IDeviceConnector.send (SPEC 0033):
 * OBD-II Mode 01 (mismo camino que ObdPidScanner) y UDS 0x22 sin codec de
 * DIDs (para DIDs fuera del MapDidCodec, gap documentado en
 * uds_did_scanner.ts). Sin estado, sin IO: los servicios componen
 * build* -> connector.send -> parse*.
 *
 * NOTA DRY (decisión de diseño 0033): ObdPidScanner conserva su propia
 * validación (exige >=4 data bytes de máscara de soporte; aquí basta 1) y
 * es copia verbatim del backend excluida de cobertura — no se toca.
 */

export const MODE_01_REQUEST = 0x01;
export const MODE_01_RESPONSE = 0x41;
export const UDS_READ_REQUEST = 0x22;
export const UDS_READ_RESPONSE = 0x62;
const UDS_NEGATIVE = 0x7f;

/** PID 0x0C -> Buffer [0x01, 0x0C]. */
export function buildMode01Request(pid: number): Buffer {
  return Buffer.from([MODE_01_REQUEST, pid]);
}

/**
 * Valida eco Mode 01 (0x41 + pid, >=1 data byte) y devuelve los data bytes.
 * connector.send ya entrega bytes UDS decodificados (decodeElm327ToUds);
 * NO DATA y demás tokens del adaptador rechazan antes como Elm327Error.
 */
export function parseMode01Response(resp: Buffer, pid: number): Buffer {
  if (resp.length < 3 || resp[0] !== MODE_01_RESPONSE || resp[1] !== pid) {
    throw new ProtocolError(
      `Unexpected Mode 01 response for PID 0x${pid.toString(16).toUpperCase().padStart(2, '0')}.`
    );
  }
  return resp.subarray(2);
}

/** 'ABCD' -> [0xAB, 0xCD]. El llamador valida antes el formato 4-hex. */
export function didToBytes(code: string): readonly [number, number] {
  const value = parseInt(code, 16);
  return [(value >> 8) & 0xff, value & 0xff];
}

/** DID crudo -> Buffer [0x22, hi, lo]. */
export function buildUdsReadRequest(hi: number, lo: number): Buffer {
  return Buffer.from([UDS_READ_REQUEST, hi, lo]);
}

/**
 * Valida una respuesta UDS 0x22 cruda: 0x7F -> UDSNegativeResponseError
 * (passthrough de negativas del codec ELM327); eco 0x62+DID y >=1 byte de
 * payload -> payload; resto -> ProtocolError.
 */
export function parseUdsReadResponse(resp: Buffer, hi: number, lo: number): Buffer {
  if (resp.length >= 3 && resp[0] === UDS_NEGATIVE) {
    throw new UDSNegativeResponseError(resp[1], resp[2]);
  }
  if (resp.length < 4 || resp[0] !== UDS_READ_RESPONSE || resp[1] !== hi || resp[2] !== lo) {
    throw new ProtocolError('Unexpected raw UDS 0x22 response (bad echo or missing payload).');
  }
  return resp.subarray(3);
}
```

### 4.3 `packages/mobile/src/services/sensor_reader.ts` (REESCRITO — fichero íntegro)

```ts
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useDeviceStore } from '@/store/device_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';
import { catalogIndex, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import {
  buildMode01Request,
  parseMode01Response,
  buildUdsReadRequest,
  parseUdsReadResponse,
  didToBytes
} from '@/infrastructure/raw_read_codec';

/** Error reconocible cuando no hay sesión UDS viva. Los consumidores lo mapean a "desconectado". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Referencia genérica de código legible en vivo (RF3): PID Mode 01 o DID UDS. */
export interface CodeRef {
  readonly kind: CodeKind;
  readonly code: string;
}

/** Forma string canónica de un CodeRef: 'PID:0C' / 'DID:0093' (== sensorKey de 0032). */
export function refKey(ref: CodeRef): string {
  return sensorKey(ref.kind, ref.code);
}

const REF_STRING_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/** 'PID:0C'/'DID:0093' → CodeRef; cualquier otro string (p. ej. 'IDE00193' legado) → null. */
export function parseRefString(ref: string): CodeRef | null {
  const match = REF_STRING_PATTERN.exec(ref);
  if (!match) {
    return null;
  }
  const kind: CodeKind = match[1] === 'PID' ? 'PID' : 'DID';
  return { kind, code: match[2] };
}

/**
 * Mutex de transporte (SPEC 0033 §2): el pipe BLE solo admite UNA
 * writeAndRead en vuelo (react_native_ble_byte_pipe.ts:29,40) y el connector
 * no encola — dos send() solapados se corrompen mutuamente. TODA operación
 * de transporte de este módulo pasa por aquí, serializando también entre
 * hooks/pantallas montados a la vez. Un fallo no rompe la cadena.
 */
let queueTail: Promise<unknown> = Promise.resolve();
function enqueue<T>(op: () => Promise<T>): Promise<T> {
  const run = queueTail.then(op, op);
  queueTail = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

/** Singleton del traductor legado (claves 'IDE00193'…) — camino readSensor intacto. */
const translator = new ODXTranslator(loadOdxFormulas());

/** Traductor sobre TODO el catálogo 0032, claves sensorKey ('PID:0C', 'DID:0093'). */
let catalogTranslator: ODXTranslator | null = null;
function getCatalogTranslator(): ODXTranslator {
  if (!catalogTranslator) {
    const formulas = new Map<string, ODXFormula>();
    catalogIndex().forEach((def, key) => {
      formulas.set(key, toOdxFormula(def));
    });
    catalogTranslator = new ODXTranslator(formulas);
  }
  return catalogTranslator;
}

function requireSession(): VgateStack {
  const session = useDeviceStore.getState().activeSession;
  if (!session) {
    throw new NoActiveSessionError();
  }
  return session;
}

const PID_CODE_PATTERN = /^[0-9A-F]{2}$/;
const DID_CODE_PATTERN = /^[0-9A-F]{4}$/;

function assertValidCode(ref: CodeRef): void {
  const pattern = ref.kind === 'PID' ? PID_CODE_PATTERN : DID_CODE_PATTERN;
  if (!pattern.test(ref.code)) {
    throw new ProtocolError(`Invalid ${ref.kind} code "${ref.code}".`);
  }
}

async function readPidBytes(session: VgateStack, code: string): Promise<Buffer> {
  const pid = parseInt(code, 16);
  const resp = await enqueue(() => session.connector.send(buildMode01Request(pid)));
  return parseMode01Response(resp, pid);
}

async function readDidBytes(session: VgateStack, code: string, odxId: string | undefined): Promise<Buffer> {
  if (odxId !== undefined) {
    return enqueue(() => session.handler.readDataByIdentifier(odxId));
  }
  const [hi, lo] = didToBytes(code);
  const resp = await enqueue(() => session.connector.send(buildUdsReadRequest(hi, lo)));
  return parseUdsReadResponse(resp, hi, lo);
}

/** DTO raw (RF4): payload hex + longitud, sin unidad ni rango — la UI (0034) decide cómo mostrarlo. */
function rawDto(did: string, data: Buffer): SensorReadingResponseDTO {
  return {
    did,
    value: data.length,
    unit: '',
    withinRange: true,
    range: [0, 0],
    rawHex: data.toString('hex').toUpperCase()
  };
}

/**
 * Lee cualquier código identificado o SUPPORTED sobre la sesión activa (RF3):
 * PID → Mode 01 crudo (mismo camino que ObdPidScanner); DID de catálogo VAG →
 * UDSHandler vía odxId (equivalente byte a byte a readSensor, CA2); DID raw →
 * UDS 0x22 crudo. Decodifica por el catálogo 0032; sin entrada → DTO raw.
 * @throws NoActiveSessionError sin sesión; ProtocolError/Elm327Error/
 *   UDSNegativeResponseError/InvalidSensorDataError en respuestas malformadas.
 */
export async function readCode(ref: CodeRef): Promise<SensorReadingResponseDTO> {
  const session = requireSession();
  assertValidCode(ref);
  const key = refKey(ref);
  const def = catalogIndex().get(key);
  const data =
    ref.kind === 'PID'
      ? await readPidBytes(session, ref.code)
      : await readDidBytes(session, ref.code, def?.odxId);
  if (!def) {
    return rawDto(key, data);
  }
  const sv = getCatalogTranslator().parse(key, data);
  return { did: def.odxId ?? key, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}

/** Default del hook (RF5): ref canónica → readCode; DID legado ('IDE00193') → readSensor. */
export async function readCodeByRef(ref: string): Promise<SensorReadingResponseDTO> {
  const parsed = parseRefString(ref);
  return parsed ? readCode(parsed) : readSensor(ref);
}

/**
 * Lee un DID de la sesión UDS activa y lo traduce a SensorReadingResponseDTO.
 * Contrato EXACTO pre-0033 (retro-compat RF3); único cambio interno: la
 * operación de transporte pasa por el mutex enqueue().
 * @throws NoActiveSessionError si device_store.activeSession es null.
 */
export async function readSensor(did: string): Promise<SensorReadingResponseDTO> {
  const session = requireSession();
  const raw = await enqueue(() => session.handler.readDataByIdentifier(did));
  const sv = translator.parse(did, raw);
  return { did, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}
```

### 4.4 `packages/mobile/src/hooks/useLiveReadings.ts` (REESCRITO — fichero íntegro)

```ts
import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodeByRef } from '@/services/sensor_reader';

export interface LiveReadingsState {
  [ref: string]: SensorReadingResponseDTO | null;
}

/** Mapa inicial/no-data: cada ref → null. */
function nullMap(refs: readonly string[]): LiveReadingsState {
  const map: LiveReadingsState = {};
  for (const ref of refs) {
    map[ref] = null;
  }
  return map;
}

/**
 * Sondea read(ref) para cada ref de `refs` cada `intervalMs` (default 1000).
 * `refs` admite refs canónicas ('PID:0C', 'DID:0093') y DIDs legados
 * ('IDE00193'): readCodeByRef despacha (RF5, SPEC 0033). El estado se clava
 * por el string de entrada. El tick es SECUENCIAL (el transporte ELM327 es
 * estrictamente request/response — contrato 0033 §2) y se SALTA si el
 * anterior sigue en vuelo (la cola no crece con lecturas lentas). Fallo o
 * falta de sesión → null (no-data). Limpia el intervalo al desmontar.
 * `read` inyectable para tests.
 */
export function useLiveReadings(
  refs: readonly string[],
  intervalMs: number = 1000,
  read: (ref: string) => Promise<SensorReadingResponseDTO> = readCodeByRef
): LiveReadingsState {
  const refsKey = refs.join(',');
  const [readings, setReadings] = useState<LiveReadingsState>(() => nullMap(refs));
  const readRef = useRef(read);

  useEffect(() => {
    readRef.current = read;
  }, [read]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const current = refsKey ? refsKey.split(',') : [];
    setReadings(nullMap(current));
    const tick = async (): Promise<void> => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      try {
        for (const ref of current) {
          if (cancelled) {
            return;
          }
          try {
            const r = await readRef.current(ref);
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: r }));
            }
          } catch {
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: null }));
            }
          }
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const id = setInterval(() => {
      void tick();
    }, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [refsKey, intervalMs]);

  return readings;
}
```

---

## 5. Fixtures y oráculos VERIFICADOS PROGRAMÁTICAMENTE

Script: `scratchpad/verify_0033_oracles.js` (replica exactamente `parseMode01Response`/`parseUdsReadResponse` prescritos, `applyBytesLinear`/`applyLinear` de 0032 y el redondeo 0.1 de `ODXTranslator`). **Salida íntegra real (exit 0)**:

```
CA1 data bytes de 41 0C 1A F8: [26,248] (expected [26,248]) OK
CA1 PID 0C [0x1A,0xF8] -> rpm: 1726 (expected 1726) OK
PID 0D [0x78] -> km/h: 120 (expected 120) OK
PID 05 [0x87] -> °C: 95 (expected 95) OK
CA2 payload UDS de 62 00 93 18: [24] (expected [24]) OK
CA2 DID 0093 [0x18] -> bar: 12 (expected 12) OK
didToBytes(ABCD): [171,205] (expected [171,205]) OK
didToBytes(0091): [0,145] (expected [0,145]) OK
RF4 rawHex: "0102" (expected "0102") OK
RF4 value = longitud: 2 (expected 2) OK
RF4 raw PID 1C rawHex: "06" (expected "06") OK
CA3 eco de PID distinto (41 0B .. para 0C): "ProtocolError" (expected "ProtocolError") OK
CA3 longitud corta (41 0C): "ProtocolError" (expected "ProtocolError") OK
CA3 servicio no-41 (7F 01 12): "ProtocolError" (expected "ProtocolError") OK
CA3 BYTES_LINEAR corto (1 byte para fórmula de 2): "InvalidSensorDataError" (expected "InvalidSensorDataError") OK
Raw DID negativa (7F 22 31): "UDSNegativeResponseError" (expected "UDSNegativeResponseError") OK
Raw DID eco distinto: "ProtocolError" (expected "ProtocolError") OK
Raw DID sin payload (62 AB CD): "ProtocolError" (expected "ProtocolError") OK
Framing: decodeElm327ToUds("41 0C 1A F8\r>"): [65,12,26,248] (expected [65,12,26,248]) OK

ALL 0033 ORACLES VERIFIED OK
```

**Fixtures de mock NORMATIVOS (nivel correcto de la pila)** — los mocks imitan `connector.send`/`handler.readDataByIdentifier` (Buffers UDS decodificados). El camino ELM327 real es: pipe devuelve ASCII `"41 0C 1A F8\r>"` → `decodeElm327ToUds` → `send()` resuelve `Buffer [0x41,0x0C,0x1A,0xF8]`; los tokens NO DATA/CAN ERROR hacen que `send()` RECHACE con `Elm327Error` (nunca llegan como Buffer). Tabla:

| Caso | Mock | Resultado esperado |
|---|---|---|
| CA1 PID 0C | `send` resuelve `Buffer.from([0x41, 0x0c, 0x1a, 0xf8])` | `{ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] }` |
| PID 0D | `send` resuelve `Buffer.from([0x41, 0x0d, 0x78])` | `{ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] }` |
| CA2 DID 0093 | `readDataByIdentifier` resuelve `Buffer.from([0x18])` | idéntico a `readSensor('IDE00193')`: `{ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] }` |
| RF4 PID raw 1C | `send` resuelve `Buffer.from([0x41, 0x1c, 0x06])` | `{ did: 'PID:1C', value: 1, unit: '', withinRange: true, range: [0, 0], rawHex: '06' }` |
| RF4 DID raw ABCD | `send` resuelve `Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02])` | `{ did: 'DID:ABCD', value: 2, unit: '', withinRange: true, range: [0, 0], rawHex: '0102' }`; `send` llamado con `Buffer.from([0x22, 0xab, 0xcd])` |
| CA3 eco distinto | `send` resuelve `Buffer.from([0x41, 0x0b, 0x12])` para PID 0C | rechaza `ProtocolError` |
| CA3 NO DATA | `send` RECHAZA `new Elm327Error('ELM327: NO DATA (no response from ECU)')` | rechaza `Elm327Error` |
| CA3 longitud corta | `send` resuelve `Buffer.from([0x41, 0x0c, 0x1a])` (1 data byte, fórmula de 2) | rechaza `InvalidSensorDataError` |
| DID raw negativa | `send` resuelve `Buffer.from([0x7f, 0x22, 0x31])` | rechaza `UDSNegativeResponseError` (`errorCode === 0x31`) |

---

## 6. Especificación EXACTA de tests (Agente Tests)

Reglas TS-estrictas (lección §37): cero `any` implícito; los callbacks de `jest.fn()` tipados; nada de `react-test-renderer` directo (hooks vía `@testing-library/react-native` como `useLiveReadings.test.ts`). Todos los valores esperados salen de §5. **PROHIBIDO modificar los ficheros de test existentes** (§7).

### 6.1 `src/infrastructure/raw_read_codec.test.ts`

`describe('raw_read_codec (SPEC 0033)')` con:

- `describe('buildMode01Request / buildUdsReadRequest')`
  - `it('construye [0x01, pid] y [0x22, hi, lo]')`: `expect([...buildMode01Request(0x0c)]).toEqual([0x01, 0x0c]);` `expect([...buildUdsReadRequest(0xab, 0xcd)]).toEqual([0x22, 0xab, 0xcd]);`
- `describe('parseMode01Response')`
  - `it('devuelve los data bytes de una respuesta válida')`: `expect([...parseMode01Response(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]), 0x0c)]).toEqual([0x1a, 0xf8]);`
  - `it('lanza ProtocolError con eco de PID distinto')`: `Buffer.from([0x41, 0x0b, 0x12])` con pid `0x0c` → `expect(() => ...).toThrow(ProtocolError)`.
  - `it('lanza ProtocolError con longitud corta (sin data bytes)')`: `Buffer.from([0x41, 0x0c])`.
  - `it('lanza ProtocolError con servicio no-41 (negativa 7F)')`: `Buffer.from([0x7f, 0x01, 0x12])`.
- `describe('didToBytes')`
  - `it('convierte el hex4 a sus dos bytes')`: `expect(didToBytes('ABCD')).toEqual([0xab, 0xcd]);` `expect(didToBytes('0091')).toEqual([0x00, 0x91]);`
- `describe('parseUdsReadResponse')`
  - `it('devuelve el payload de una respuesta 0x62 con eco correcto')`: `[...parseUdsReadResponse(Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02]), 0xab, 0xcd)]` → `[0x01, 0x02]`.
  - `it('lanza UDSNegativeResponseError con NRC en una 7F')`: sobre `Buffer.from([0x7f, 0x22, 0x31])`, capturar con `try/catch` o `expect(() => ...).toThrow(UDSNegativeResponseError)` y comprobar `errorCode === 0x31` (instancia capturada tipada `UDSNegativeResponseError`).
  - `it('lanza ProtocolError con eco de DID distinto')`: `Buffer.from([0x62, 0x00, 0x93, 0x18])` con `0xab, 0xcd`.
  - `it('lanza ProtocolError sin payload (62 AB CD)')`: `Buffer.from([0x62, 0xab, 0xcd])`.

### 6.2 `src/services/read_code.test.ts`

Cabecera normativa (mismo patrón de mock del store que `sensor_reader.test.ts`, ampliado con `connector`):

```ts
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';

const mockReadDataByIdentifier = jest.fn();
const mockSend = jest.fn();
let mockActiveSession:
  | { handler: { readDataByIdentifier: jest.Mock }; connector: { send: jest.Mock } }
  | null = null;

jest.mock('@/store/device_store', () => ({
  useDeviceStore: {
    getState: () => ({ activeSession: mockActiveSession })
  }
}));

import { readCode, readCodeByRef, readSensor, parseRefString, refKey, NoActiveSessionError } from './sensor_reader';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockActiveSession = {
    handler: { readDataByIdentifier: mockReadDataByIdentifier },
    connector: { send: mockSend }
  };
});
```

⚠️ Regla del fichero: TODO deferred creado en un test DEBE resolverse/rechazarse dentro del propio test (el mutex de `sensor_reader` es estado de módulo compartido: una operación colgada bloquearía los tests siguientes del mismo fichero).

- `describe('parseRefString / refKey')`
  - `it('parsea refs canónicas y devuelve null para DIDs legados')`: `expect(parseRefString('PID:0C')).toEqual({ kind: 'PID', code: '0C' });` `expect(parseRefString('DID:0093')).toEqual({ kind: 'DID', code: '0093' });` `expect(parseRefString('IDE00193')).toBeNull();` `expect(parseRefString('pid:0c')).toBeNull();` `expect(refKey({ kind: 'PID', code: '0C' })).toBe('PID:0C');`
- `describe('readCode — CA4 (sin sesión)')`
  - `it('lanza NoActiveSessionError y no toca el transporte')`: `mockActiveSession = null;` → `await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(NoActiveSessionError);` y `expect(mockSend).not.toHaveBeenCalled();`
- `describe('readCode — CA1 (PID identificado, Mode 01)')`
  - `it('decodifica 41 0C 1A F8 como 1726 rpm con la fórmula del catálogo')`: `mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));` → resultado `toEqual({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] })`; y `expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x01, 0x0c]));` `expect(mockReadDataByIdentifier).not.toHaveBeenCalled();`
  - `it('decodifica 41 0D 78 como 120 km/h')`: fixture §5 → `toEqual({ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] })`.
- `describe('readCode — CA2 (DID VAG, equivalencia con readSensor)')`
  - `it('DID:0093 devuelve EXACTAMENTE lo mismo que readSensor(IDE00193)')`: `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));` `const viaCode = await readCode({ kind: 'DID', code: '0093' });` `const viaLegacy = await readSensor('IDE00193');` `expect(viaCode).toEqual(viaLegacy);` `expect(viaCode).toEqual({ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] });` `expect(mockReadDataByIdentifier).toHaveBeenNthCalledWith(1, 'IDE00193');` `expect(mockSend).not.toHaveBeenCalled();`
- `describe('readCode — RF4 (raw sin catálogo)')`
  - `it('PID fuera de catálogo devuelve DTO raw con rawHex')`: fixture PID 1C §5, aserción `toEqual` completa.
  - `it('DID fuera de catálogo lee por 0x22 crudo y devuelve DTO raw')`: fixture DID ABCD §5, aserción `toEqual` completa + `expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x22, 0xab, 0xcd]));` + `expect(mockReadDataByIdentifier).not.toHaveBeenCalled();`
  - `it('DID raw con respuesta negativa 7F rechaza UDSNegativeResponseError')`: `mockSend.mockResolvedValue(Buffer.from([0x7f, 0x22, 0x31]));` → `rejects.toBeInstanceOf(UDSNegativeResponseError)`.
- `describe('readCode — CA3 (malformadas)')`
  - `it('eco de PID distinto rechaza ProtocolError')`, `it('NO DATA del ELM327 rechaza Elm327Error')` (`mockSend.mockRejectedValue(new Elm327Error('ELM327: NO DATA (no response from ECU)'));`), `it('payload corto para la fórmula rechaza InvalidSensorDataError')` (`Buffer.from([0x41, 0x0c, 0x1a])`), `it('código con formato inválido rechaza ProtocolError sin tocar el transporte')` (`readCode({ kind: 'PID', code: 'ZZ' })` → `rejects.toBeInstanceOf(ProtocolError)` y `mockSend` no llamado).
- `describe('readCodeByRef — despacho (RF3/RF5)')`
  - `it('una ref canónica PID va por connector.send')`: fixture CA1, `await readCodeByRef('PID:0C')` → `value === 1726` y handler no llamado.
  - `it('un DID legado va por readSensor/handler')`: `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));` `await readCodeByRef('IDE00193')` → `did === 'IDE00193'`, `mockSend` no llamado.
- `describe('serialización del transporte (NFR concurrencia, contrato §2)')`
  - `it('dos readCode concurrentes no solapan send(): el 2º espera al 1º')`:
    ```ts
    const first = deferred<Buffer>();
    mockSend.mockReturnValueOnce(first.promise).mockResolvedValueOnce(Buffer.from([0x41, 0x0d, 0x78]));
    const p1 = readCode({ kind: 'PID', code: '0C' });
    const p2 = readCode({ kind: 'PID', code: '0D' });
    await Promise.resolve();
    expect(mockSend).toHaveBeenCalledTimes(1);
    first.resolve(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(r1.value).toBe(1726);
    expect(r2.value).toBe(120);
    ```
  - `it('un fallo en la cola no bloquea la lectura siguiente')`: 1ª `mockSend.mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))`, 2ª resuelve fixture 0D; `p1` rechaza (`await expect(p1).rejects.toBeInstanceOf(Elm327Error);`), `p2` resuelve 120.
  - `it('readSensor y readCode comparten el mismo mutex')`: `mockReadDataByIdentifier.mockReturnValueOnce(first.promise)` (deferred), lanzar `readSensor('IDE00193')` y después `readCode({ kind: 'PID', code: '0D' })` (send resuelve fixture 0D); tras `await Promise.resolve()`, `expect(mockSend).not.toHaveBeenCalled();` resolver `first` con `Buffer.from([0x18])` → ambos resuelven y `mockSend` llamado 1 vez.

### 6.3 `src/hooks/useLiveReadings.refs.test.ts`

Cabecera: mismo patrón que `useLiveReadings.test.ts` (`renderHook`/`act` de `@testing-library/react-native`, `jest.useFakeTimers()` en `beforeEach`, `jest.useRealTimers()` en `afterEach`). Para el test del default se mockea el módulo del servicio:

```ts
const mockReadCodeByRef = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (ref: string) => mockReadCodeByRef(ref)
}));
```

(Es seguro: el hook SOLO importa `readCodeByRef` de ese módulo.)

- `it('sondea refs mixtas (PID canónico + DID legado) y clava el estado por el string de entrada')`: `read` inyectado que resuelve `{ ...base, did: ref }` por ref; refs `['PID:0C', 'IDE00193']`; tras `await act(async () => { await jest.advanceTimersByTimeAsync(1000); });` → `result.current['PID:0C']` y `result.current.IDE00193` no nulos; `expect(read).toHaveBeenCalledWith('PID:0C');` `expect(read).toHaveBeenCalledWith('IDE00193');`
- `it('CA3: el fallo de una ref mapea a null sin tumbar las demás')`: `read` inyectado: rechaza `new Error('ProtocolError')` para `'PID:0C'`, resuelve lectura para `'IDE00193'` → `result.current['PID:0C']` `toBeNull()`, `result.current.IDE00193` `toEqual(...)`.
- `it('las lecturas de un tick son secuenciales (no solapadas)')`: `read` inyectado que hace push de `` `start:${ref}` ``, `await Promise.resolve()`, push de `` `end:${ref}` `` y resuelve; refs `['A', 'B']` (nota: refs no canónicas valen — `read` está inyectado); tras el primer tick → `expect(order).toEqual(['start:A', 'end:A', 'start:B', 'end:B']);`
- `it('si un tick sigue en vuelo, los siguientes se saltan (guard inFlight)')`: `read` inyectado que devuelve `new Promise<never>(() => {})` (nunca resuelve); refs `['A', 'B']`; `await act(async () => { await jest.advanceTimersByTimeAsync(3500); });` → `expect(read).toHaveBeenCalledTimes(1);` (solo la 1ª ref del 1º tick; ni la 2ª ref ni ticks nuevos).
- `it('sin read inyectado usa readCodeByRef como default (RF5)')`: `mockReadCodeByRef.mockResolvedValue({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] });` `renderHook(() => useLiveReadings(['PID:0C']));` tras un tick → `expect(mockReadCodeByRef).toHaveBeenCalledWith('PID:0C');`

---

## 7. Tests preexistentes afectados (evidencia grep — lecciones §35/§36)

Grep de TODOS los consumidores de `SensorReadingResponseDTO`/`readSensor`/`useLiveReadings`/`.did` en `packages/mobile/src` y `packages/shared` (ejecutado sobre el árbol real):

| Fichero | Cómo consume | ¿Roto por 0033? |
|---|---|---|
| `src/services/sensor_reader.test.ts` | `readSensor` + mock store `{ handler }` (sin `connector`) | **NO** — `readSensor` conserva contrato y DTO exactos; su camino solo toca `session.handler` (el mutex es transparente por llamada); los 8 `toEqual` siguen válidos. NO SE MODIFICA. |
| `src/hooks/useLiveReadings.test.ts` | hook con `read` SIEMPRE inyectado, fake timers `advanceTimersByTimeAsync` | **NO** — el tick secuencial resuelve por microtasks dentro de `act`; el guard no se activa con mocks que resuelven/rechazan al instante; unmount/clearInterval intactos. NO SE MODIFICA. |
| `src/screens/DashboardScreen.test.tsx` | `jest.mock('@/services/sensor_reader')` con factory propia de `readSensor` | **NO** — DashboardScreen importa solo `readSensor` (línea 4); la factory del mock sigue cubriendo lo importado. |
| `src/screens/HomeScreen.test.tsx` / `TelemetryAdvancedScreen.test.tsx` | mockean `@/hooks/useLiveReadings` entero | **NO**. |
| `src/services/storage.test.ts` / `reading_retention.test.ts` / `useSensorHistory` | literales `SensorReadingResponseDTO` sin `rawHex` | **NO** — `rawHex` es opcional (aditivo). |
| Pantallas producción (`HomeScreen.tsx:43`, `TelemetryAdvancedScreen.tsx:42`) | pasan DIDs legados `'IDE00193'…` | **NO** — `readCodeByRef` los enruta a `readSensor` (comportamiento byte-idéntico). No se tocan (SPEC 0034). |
| `packages/backend` | comparte `SensorReadingResponseDTO` | **NO** — campo opcional aditivo; el orquestador corre igualmente la suite backend (§9). |

**Conclusión: cero tests existentes se modifican en este ciclo.** Si Dev implementa exactamente §4, la suite previa queda verde; cualquier rojo en esos ficheros es desviación del contrato, no "test legado a actualizar".

---

## 8. Riesgos y mitigaciones (prescritas de entrada, lección §4)

- **R1 — Corrupción por send concurrente (CONFIRMADO por lectura de código, §2)**: mitigado en este ciclo con mutex `enqueueTransportOp()` (exportado tras Review) + tick secuencial + guard `inFlight` (§4.3/§4.4), con tests dedicados (§6.2 serialización, §6.3 guard). **Scoping (hallazgo de Review)**: mitigado para lecturas vivas Y para discovery — `discovery_runner.ts` envuelve el `connector`/`handler` que inyecta a los escáneres con wrappers cuyo `send`/`readDataByIdentifier` pasa por el mismo mutex (test dedicado en `discovery_runner.test.ts`); los escáneres (`ObdPidScanner`/`UdsDidScanner`) siguen sin conocer la cola por diseño (decisión DRY §0.6). No se toca el transporte.
- **R2 — Cola creciente con lecturas lentas**: acotada por diseño — cada op expira (pipe 3s / UDSHandler 1s×2) y el guard impide encolar ticks sobre uno vivo. `DashboardScreen` (500ms, un solo DID) puede intercalar como mucho 1 op por hueco: aceptable.
- **R3 — Asimetría del campo `did`** (`readCode('DID:0093')` → `'IDE00193'`, raro pero deliberado): el estado del hook se clava por el string de ENTRADA (no por `dto.did`), así que la UI no lo nota; la persistencia gana continuidad histórica. Documentado en §0.1; la UI 0034 debe usar la clave del mapa, no `dto.did`, para indexar.
- **R4 — Iteración de `ReadonlyMap` y target TS**: prescrito `catalogIndex().forEach(...)` (no `for...of` sobre el Map) para no depender de `downlevelIteration` en el tsconfig de Expo.
- **R5 — Raw DID sin retry/timeout del UDSHandler**: el 0x22 crudo va sin retry (paridad con `ObdPidScanner`, que tampoco lo tiene); el timeout de 3s del pipe acota. La sesión extendida ya está abierta por `establishSession()` (`connection_session.ts:27`), así que no hay check `sessionOpen` que replicar.
- **R6 — Estado de módulo en tests** (mutex + traductor memoizado): los tests de §6.2 deben settle-ar todo deferred dentro de su test (regla escrita en §6.2). El traductor memoizado es puro/determinista: sin riesgo de orden.
- **R7 — Fixture al nivel equivocado**: prohibido mockear con ASCII (`'41 0C 1A F8\r>'`) a nivel connector — ese es el nivel del pipe. Tabla normativa de fixtures en §5.

---

## 9. Pasos del orquestador

1. Lanzar Tests (§6) y Dev (§4) EN PARALELO con este contrato verbatim (ficheros disjuntos; Tests escribe contra contrato, no contra código verde).
2. Verificación propia (independiente de autoinformes): `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` **y** `cd packages/backend && ../../node_modules/.bin/jest.cmd --silent` (el DTO compartido cambió) + typecheck (`npx tsc --noEmit` en mobile o el script equivalente).
3. Review: apuntar el prompt a la **correctitud del wiring de concurrencia** (mutex realmente envolviendo TODAS las ops de transporte, guard/cleanup del hook, no-recreación del intervalo) — lección §12; y a que ningún test existente fue tocado.
4. **CA6 queda `[ ]` (manual, hardware real con el Vgate)** — anotarlo en la SPEC al cerrar; puede validarse junto a RF7/CA6 de SPEC 0024 en la misma sesión de coche. Esta SPEC NO toca nada nativo (cero cambios en app.json/eas.json/gradle): no requiere prebuild ni APK nuevo para el ciclo headless; el APK para CA6 sale del pipeline ya existente.
5. Docs: marcar `[x]` solo RF/CA verificados por tests (CA1-CA5); CA6 `[ ]` con nota de verificación manual del usuario (regla dura, lección §32).
