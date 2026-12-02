# DESIGN CONTRACT — SPEC 0033: Generalized live reading (Mode 01 PIDs + catalog-driven UDS DIDs)

**Agent**: Architect · **Date**: 2026-07-22 · **Consumers**: Tests Agent and Dev Agent IN PARALLEL on disjoint files (`*.test.ts*` vs. production). Signatures, names, data shapes, quoted error messages and oracle values are NORMATIVE: both agents implement exactly this.

---

## 0. Summary and key decisions

1. **DTO DECISION (RF2) — the `did` field of `SensorReadingResponseDTO` is KEPT** (rename discarded): the consumer grep (§7) shows `reading.did` embedded in `storage.ts` (SQLite persistence), `DashboardScreen`, `useSensorHistory`, 4 test files with exact `toEqual`, and the hook itself. Normative semantics of the field:
   - `readSensor(did)` -> `did` = the input string, unchanged (e.g. `'IDE00193'`).
   - `readCode(ref)` with a VAG catalog entry (has `odxId`) -> `did = def.odxId` (`'IDE00193'`): CA2 gets deep equality with `readSensor` and the SQLite history of the same physical sensor does not fork.
   - `readCode(ref)` otherwise (identified PIDs and raws) -> `did` = canonical ref `'PID:0C'` / `'DID:ABCD'`.
2. **RF4 (raw)**: `SensorReadingResponseDTO` gains the **optional** field `rawHex?: string` (ADDITIVE change in `packages/shared/src/dto.ts`; zero impact on existing consumers — it is optional and only emitted by raw readings). Normative raw shape: `{ did, value: <payload length in bytes>, unit: '', withinRange: true, range: [0, 0], rawHex: <uppercase hex> }`.
3. **NFR CONCURRENCY VERIFICATION (mandatory per SPEC) — the stack DOES corrupt with concurrent `send()` calls** (evidence §2): `ReactNativeBleBytePipe` has a SINGLE `pendingChunk` slot with no queue; two overlapping `writeAndRead` calls => the second overwrites the first's handler (the second may **resolve with the bytes of the first's response** = crossed value) and the first's timeout sets `pendingChunk = undefined`, killing the second. **Mitigation prescribed and applied up front (lesson §4), in two layers WITHOUT touching the transport**: (a) a module-level promise mutex in `sensor_reader.ts` (`enqueue()`) wrapping EVERY transport operation of `readSensor`/`readCode` — it also protects the overlap between hooks mounted at once (HomeScreen + TelemetryAdvancedScreen in the navigation stack) and with `DashboardScreen.readSensor` (500ms); (b) the `useLiveReadings` tick becomes sequential (`for`-await) with an `inFlight` guard that skips ticks if the previous one is still in flight — avoids unbounded queue growth.
4. **Entry point (RF3)**: `readCode(ref: CodeRef)` with `CodeRef = { kind: 'PID'|'DID', code }` + `readCodeByRef(refString)` (hook default): parses `'PID:0C'`/`'DID:0093'` -> `readCode`; any other string (e.g. `'IDE00193'`) -> legacy `readSensor`. **`readSensor` is kept with its EXACT current contract** (its callers `DashboardScreen.tsx:103` and tests stay intact); screens are NOT touched (UI = SPEC 0034).
5. **DID path**: VAG catalog (with `odxId`) -> `session.handler.readDataByIdentifier(odxId)` (same path as today: timeout+retry+echo of the `UDSHandler`). Raw DID outside the catalog -> **raw UDS 0x22 via `connector.send([0x22, hi, lo])`** (the handler's `MapDidCodec` only knows 3 DIDs — `did_codec.ts:5-11` — and would throw `UnknownDidError`; the gap is already documented in `uds_did_scanner.ts:22-28`). The raw DID bytes ARE derivable (`'ABCD'` -> `[0xAB,0xCD]`: the discovery id IS the hex of the 2 bytes).
6. **PID path**: `connector.send([0x01, pid])` (same path as `ObdPidScanner`, `obd_pid_scanner.ts:24`), echo validation `0x41 + pid` and >=1 data byte in a new pure module `infrastructure/raw_read_codec.ts`. **DRY decision: `obd_pid_scanner.ts` is NOT refactored in this cycle** — its validation requires >=4 data bytes (support masks, different semantics), it is excluded from coverage as a verbatim copy of the backend (jest.config.js:45) and has no own test in mobile; touching it is risk with no benefit. Noted as optional future cleanup.
7. **Decoding**: module-level memoized translator over the WHOLE `catalogIndex()` (SPEC 0032) — `Map<sensorKey, toOdxFormula(def)>` -> existing `ODXTranslator` (zero hardcoded formulas in the reader, DI via catalog). **Zero new error classes**: `ProtocolError` (Mode 01 and raw 0x22 echo/length), `Elm327Error` (NO DATA, thrown by `connector.send` itself), `UDSNegativeResponseError` (0x7F on raw DID), `InvalidSensorDataError` (payload too short for the formula), `NoActiveSessionError` (existing, kept). The hook maps any rejection to `null` (CA3/CA4).
8. **Oracles verified programmatically** (lesson §14): 19 checks with real node, full log in §5. Normative mock level for Tests: **`session.connector.send` / `session.handler.readDataByIdentifier` with ALREADY decoded UDS Buffers** — `connector.send()` returns `decodeElm327ToUds(ascii)` (elm327_device_connector.ts:59-66), NEVER ASCII lines (an ASCII fixture at that level would give a false green).

---

## 1. Files

| File (under `E:\Code\Coche\`) | Action | Agent |
|---|---|---|
| `packages/shared/src/dto.ts` | MODIFIED (adds optional `rawHex?`, §4.1) | Dev |
| `packages/mobile/src/infrastructure/raw_read_codec.ts` | NEW (§4.2) | Dev |
| `packages/mobile/src/services/sensor_reader.ts` | REWRITTEN (§4.3) | Dev |
| `packages/mobile/src/hooks/useLiveReadings.ts` | REWRITTEN (§4.4) | Dev |
| `packages/mobile/src/infrastructure/raw_read_codec.test.ts` | NEW (§6.1) | Tests |
| `packages/mobile/src/services/read_code.test.ts` | NEW (§6.2) | Tests |
| `packages/mobile/src/hooks/useLiveReadings.refs.test.ts` | NEW (§6.3) | Tests |

**NOT TOUCHED** (production): `obd_pid_scanner.ts` (decision §0.6), `uds_did_scanner.ts`, `elm327_device_connector.ts`, `elm327_codec.ts`, `react_native_ble_byte_pipe.ts`, `uds_handler.ts`, `did_codec.ts`, `odx_translator.ts`, `sensor_catalog_loader.ts` and catalog JSONs, `connection_session.ts`, `vgate_stack.ts`, `device_store.ts`, no screen/component/store, nothing in `packages/backend`. **NO existing test is modified** (evidence and reasoning in §7). `jest.config.js` does NOT change: `raw_read_codec.ts` is new code (not a backend copy) and stays UNDER coverage with its own test.

---

## 2. Concurrency verification evidence (NFR)

Real path of `useLiveReadings` today: N reads per tick launched in parallel (`useLiveReadings.ts:40-46`) -> `readSensor` -> `UDSHandler.sendWithTimeout` -> `Elm327DeviceConnector.send` (NO queue: `elm327_device_connector.ts:59-66` is a direct write-then-read) -> `ReactNativeBleBytePipe.writeAndRead`:

- `react_native_ble_byte_pipe.ts:40` — `private pendingChunk: ((chunk: Buffer) => void) | undefined;` -> **a single slot, no queue**.
- `:127` — `this.pendingChunk = (chunk) => {...}` -> the 2nd concurrent call **overwrites** the 1st's handler: the chunks of request A's response are accumulated by B's handler => **B resolves with A's bytes** (silent crossed value: RPM shown as speed).
- `:122-125` — A's timeout runs `this.pendingChunk = undefined` unconditionally => **it also kills B's handler** => B dies by timeout even if its response arrives.
- The doc-comment `:29` ("At most one writeAndRead in flight — ELM327 is strict request/response") is a CALLER CONTRACT that nobody enforces today.

**Normative conclusion**: serializing is MANDATORY and is implemented in this cycle exactly as §0.3 (mutex in `sensor_reader.ts` + sequential tick with guard). The transport is not touched (NFR). The queue stays bounded: each operation is limited by `writeTimeoutMs` 3s (pipe) or `timeoutMs` 1s x 2 attempts (UDSHandler), and the `inFlight` guard prevents queuing new ticks on top of a stuck one.

---

## 3. Types and signatures (new/changed public surface)

```ts
// sensor_reader.ts
export class NoActiveSessionError extends Error { constructor(); }        // UNCHANGED
export interface CodeRef { readonly kind: CodeKind; readonly code: string; }
export function refKey(ref: CodeRef): string;                             // 'PID:0C' / 'DID:0093'
export function parseRefString(ref: string): CodeRef | null;              // no match => null (legacy)
export function readCode(ref: CodeRef): Promise<SensorReadingResponseDTO>;
export function readCodeByRef(ref: string): Promise<SensorReadingResponseDTO>;
export function readSensor(did: string): Promise<SensorReadingResponseDTO>; // EXACT current contract

// raw_read_codec.ts (pure, stateless)
export function buildMode01Request(pid: number): Buffer;                  // [0x01, pid]
export function parseMode01Response(resp: Buffer, pid: number): Buffer;   // data bytes; ProtocolError
export function didToBytes(code: string): readonly [number, number];      // 'ABCD' -> [0xAB, 0xCD]
export function buildUdsReadRequest(hi: number, lo: number): Buffer;      // [0x22, hi, lo]
export function parseUdsReadResponse(resp: Buffer, hi: number, lo: number): Buffer; // payload; UDSNegativeResponseError | ProtocolError

// useLiveReadings.ts — same arity/types; only parameter name, default and the tick's internal semantics change
export function useLiveReadings(
  refs: readonly string[],
  intervalMs?: number,                                                    // default 1000
  read?: (ref: string) => Promise<SensorReadingResponseDTO>               // default readCodeByRef
): LiveReadingsState;
```

---

## 4. Complete normative production code (Dev Agent)

### 4.1 `packages/shared/src/dto.ts` — diff (only `SensorReadingResponseDTO` is touched)

```ts
export interface SensorReadingResponseDTO {
  did: string;
  value: number;
  unit: string;
  withinRange: boolean;
  range: [number, number];
  /**
   * SPEC 0033 (RF4): raw hex payload (uppercase, no separators) for
   * SUPPORTED codes without a catalog entry. Present ONLY in raw readings
   * (in them value = payload length in bytes, unit = '', range = [0, 0]).
   */
  rawHex?: string;
}
```

(Additive and optional: backend and all existing literals keep compiling unchanged. `shared` resolves from source — `"main": "src/index.ts"` — with no build.)

### 4.2 `packages/mobile/src/infrastructure/raw_read_codec.ts` (NEW — whole file)

```ts
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';

/**
 * Pure codec for raw reads over IDeviceConnector.send (SPEC 0033):
 * OBD-II Mode 01 (same path as ObdPidScanner) and UDS 0x22 without a DID
 * codec (for DIDs outside the MapDidCodec, gap documented in
 * uds_did_scanner.ts). Stateless, no IO: services compose
 * build* -> connector.send -> parse*.
 *
 * DRY NOTE (0033 design decision): ObdPidScanner keeps its own
 * validation (requires >=4 data bytes of support mask; here 1 is enough) and
 * is a verbatim copy of the backend excluded from coverage — it is not touched.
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
 * Validates the Mode 01 echo (0x41 + pid, >=1 data byte) and returns the data bytes.
 * connector.send already delivers decoded UDS bytes (decodeElm327ToUds);
 * NO DATA and the other adapter tokens are rejected earlier as Elm327Error.
 */
export function parseMode01Response(resp: Buffer, pid: number): Buffer {
  if (resp.length < 3 || resp[0] !== MODE_01_RESPONSE || resp[1] !== pid) {
    throw new ProtocolError(
      `Unexpected Mode 01 response for PID 0x${pid.toString(16).toUpperCase().padStart(2, '0')}.`
    );
  }
  return resp.subarray(2);
}

/** 'ABCD' -> [0xAB, 0xCD]. The caller validates the 4-hex format beforehand. */
export function didToBytes(code: string): readonly [number, number] {
  const value = parseInt(code, 16);
  return [(value >> 8) & 0xff, value & 0xff];
}

/** Raw DID -> Buffer [0x22, hi, lo]. */
export function buildUdsReadRequest(hi: number, lo: number): Buffer {
  return Buffer.from([UDS_READ_REQUEST, hi, lo]);
}

/**
 * Validates a raw UDS 0x22 response: 0x7F -> UDSNegativeResponseError
 * (negative passthrough from the ELM327 codec); echo 0x62+DID and >=1 payload
 * byte -> payload; anything else -> ProtocolError.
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

### 4.3 `packages/mobile/src/services/sensor_reader.ts` (REWRITTEN — whole file)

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

/** Recognizable error when there is no live UDS session. Consumers map it to "disconnected". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Generic reference to a live-readable code (RF3): Mode 01 PID or UDS DID. */
export interface CodeRef {
  readonly kind: CodeKind;
  readonly code: string;
}

/** Canonical string form of a CodeRef: 'PID:0C' / 'DID:0093' (== sensorKey from 0032). */
export function refKey(ref: CodeRef): string {
  return sensorKey(ref.kind, ref.code);
}

const REF_STRING_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/** 'PID:0C'/'DID:0093' -> CodeRef; any other string (e.g. legacy 'IDE00193') -> null. */
export function parseRefString(ref: string): CodeRef | null {
  const match = REF_STRING_PATTERN.exec(ref);
  if (!match) {
    return null;
  }
  const kind: CodeKind = match[1] === 'PID' ? 'PID' : 'DID';
  return { kind, code: match[2] };
}

/**
 * Transport mutex (SPEC 0033 §2): the BLE pipe only admits ONE
 * writeAndRead in flight (react_native_ble_byte_pipe.ts:29,40) and the connector
 * does not queue — two overlapping send() calls corrupt each other. EVERY
 * transport operation of this module goes through here, also serializing across
 * hooks/screens mounted at the same time. A failure does not break the chain.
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

/** Legacy translator singleton (keys 'IDE00193'...) — readSensor path intact. */
const translator = new ODXTranslator(loadOdxFormulas());

/** Translator over the WHOLE 0032 catalog, sensorKey keys ('PID:0C', 'DID:0093'). */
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

/** Raw DTO (RF4): hex payload + length, no unit or range — the UI (0034) decides how to show it. */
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
 * Reads any identified or SUPPORTED code over the active session (RF3):
 * PID -> raw Mode 01 (same path as ObdPidScanner); VAG catalog DID ->
 * UDSHandler via odxId (byte-for-byte equivalent to readSensor, CA2); raw DID ->
 * raw UDS 0x22. Decodes by the 0032 catalog; no entry -> raw DTO.
 * @throws NoActiveSessionError without a session; ProtocolError/Elm327Error/
 *   UDSNegativeResponseError/InvalidSensorDataError on malformed responses.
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

/** Hook default (RF5): canonical ref -> readCode; legacy DID ('IDE00193') -> readSensor. */
export async function readCodeByRef(ref: string): Promise<SensorReadingResponseDTO> {
  const parsed = parseRefString(ref);
  return parsed ? readCode(parsed) : readSensor(ref);
}

/**
 * Reads a DID from the active UDS session and translates it to SensorReadingResponseDTO.
 * EXACT pre-0033 contract (RF3 backward compat); only internal change: the
 * transport operation goes through the enqueue() mutex.
 * @throws NoActiveSessionError if device_store.activeSession is null.
 */
export async function readSensor(did: string): Promise<SensorReadingResponseDTO> {
  const session = requireSession();
  const raw = await enqueue(() => session.handler.readDataByIdentifier(did));
  const sv = translator.parse(did, raw);
  return { did, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}
```

### 4.4 `packages/mobile/src/hooks/useLiveReadings.ts` (REWRITTEN — whole file)

```ts
import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodeByRef } from '@/services/sensor_reader';

export interface LiveReadingsState {
  [ref: string]: SensorReadingResponseDTO | null;
}

/** Initial/no-data map: each ref -> null. */
function nullMap(refs: readonly string[]): LiveReadingsState {
  const map: LiveReadingsState = {};
  for (const ref of refs) {
    map[ref] = null;
  }
  return map;
}

/**
 * Polls read(ref) for each ref in `refs` every `intervalMs` (default 1000).
 * `refs` accepts canonical refs ('PID:0C', 'DID:0093') and legacy DIDs
 * ('IDE00193'): readCodeByRef dispatches (RF5, SPEC 0033). State is keyed
 * by the input string. The tick is SEQUENTIAL (the ELM327 transport is
 * strictly request/response — contract 0033 §2) and is SKIPPED if the
 * previous one is still in flight (the queue does not grow with slow reads).
 * Failure or lack of session -> null (no-data). Clears the interval on unmount.
 * `read` is injectable for tests.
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

## 5. Fixtures and PROGRAMMATICALLY VERIFIED oracles

Script: `scratchpad/verify_0033_oracles.js` (replicates exactly the prescribed `parseMode01Response`/`parseUdsReadResponse`, `applyBytesLinear`/`applyLinear` from 0032 and the 0.1 rounding of `ODXTranslator`). **Full real output (exit 0)**:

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

**NORMATIVE mock fixtures (correct stack level)** — the mocks imitate `connector.send`/`handler.readDataByIdentifier` (decoded UDS Buffers). The real ELM327 path is: pipe returns ASCII `"41 0C 1A F8\r>"` -> `decodeElm327ToUds` -> `send()` resolves `Buffer [0x41,0x0C,0x1A,0xF8]`; the NO DATA/CAN ERROR tokens make `send()` REJECT with `Elm327Error` (they never arrive as a Buffer). Table:

| Case | Mock | Expected result |
|---|---|---|
| CA1 PID 0C | `send` resolves `Buffer.from([0x41, 0x0c, 0x1a, 0xf8])` | `{ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] }` |
| PID 0D | `send` resolves `Buffer.from([0x41, 0x0d, 0x78])` | `{ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] }` |
| CA2 DID 0093 | `readDataByIdentifier` resolves `Buffer.from([0x18])` | identical to `readSensor('IDE00193')`: `{ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] }` |
| RF4 raw PID 1C | `send` resolves `Buffer.from([0x41, 0x1c, 0x06])` | `{ did: 'PID:1C', value: 1, unit: '', withinRange: true, range: [0, 0], rawHex: '06' }` |
| RF4 raw DID ABCD | `send` resolves `Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02])` | `{ did: 'DID:ABCD', value: 2, unit: '', withinRange: true, range: [0, 0], rawHex: '0102' }`; `send` called with `Buffer.from([0x22, 0xab, 0xcd])` |
| CA3 different echo | `send` resolves `Buffer.from([0x41, 0x0b, 0x12])` for PID 0C | rejects `ProtocolError` |
| CA3 NO DATA | `send` REJECTS `new Elm327Error('ELM327: NO DATA (no response from ECU)')` | rejects `Elm327Error` |
| CA3 short length | `send` resolves `Buffer.from([0x41, 0x0c, 0x1a])` (1 data byte, 2-byte formula) | rejects `InvalidSensorDataError` |
| Raw DID negative | `send` resolves `Buffer.from([0x7f, 0x22, 0x31])` | rejects `UDSNegativeResponseError` (`errorCode === 0x31`) |

---

## 6. EXACT test specification (Tests Agent)

Strict-TS rules (lesson §37): zero implicit `any`; `jest.fn()` callbacks typed; no direct `react-test-renderer` (hooks via `@testing-library/react-native` as in `useLiveReadings.test.ts`). All expected values come from §5. **MODIFYING the existing test files is FORBIDDEN** (§7).

### 6.1 `src/infrastructure/raw_read_codec.test.ts`

`describe('raw_read_codec (SPEC 0033)')` with:

- `describe('buildMode01Request / buildUdsReadRequest')`
  - `it('builds [0x01, pid] and [0x22, hi, lo]')`: `expect([...buildMode01Request(0x0c)]).toEqual([0x01, 0x0c]);` `expect([...buildUdsReadRequest(0xab, 0xcd)]).toEqual([0x22, 0xab, 0xcd]);`
- `describe('parseMode01Response')`
  - `it('returns the data bytes of a valid response')`: `expect([...parseMode01Response(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]), 0x0c)]).toEqual([0x1a, 0xf8]);`
  - `it('throws ProtocolError on a different PID echo')`: `Buffer.from([0x41, 0x0b, 0x12])` with pid `0x0c` -> `expect(() => ...).toThrow(ProtocolError)`.
  - `it('throws ProtocolError on short length (no data bytes)')`: `Buffer.from([0x41, 0x0c])`.
  - `it('throws ProtocolError on non-41 service (7F negative)')`: `Buffer.from([0x7f, 0x01, 0x12])`.
- `describe('didToBytes')`
  - `it('converts the 4-hex to its two bytes')`: `expect(didToBytes('ABCD')).toEqual([0xab, 0xcd]);` `expect(didToBytes('0091')).toEqual([0x00, 0x91]);`
- `describe('parseUdsReadResponse')`
  - `it('returns the payload of a 0x62 response with correct echo')`: `[...parseUdsReadResponse(Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02]), 0xab, 0xcd)]` -> `[0x01, 0x02]`.
  - `it('throws UDSNegativeResponseError with the NRC on a 7F')`: on `Buffer.from([0x7f, 0x22, 0x31])`, capture with `try/catch` or `expect(() => ...).toThrow(UDSNegativeResponseError)` and check `errorCode === 0x31` (captured instance typed `UDSNegativeResponseError`).
  - `it('throws ProtocolError on a different DID echo')`: `Buffer.from([0x62, 0x00, 0x93, 0x18])` with `0xab, 0xcd`.
  - `it('throws ProtocolError without payload (62 AB CD)')`: `Buffer.from([0x62, 0xab, 0xcd])`.

### 6.2 `src/services/read_code.test.ts`

Normative header (same store-mock pattern as `sensor_reader.test.ts`, extended with `connector`):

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

WARNING — file rule: EVERY deferred created in a test MUST be resolved/rejected within the test itself (the `sensor_reader` mutex is shared module state: a hanging operation would block the following tests in the same file).

- `describe('parseRefString / refKey')`
  - `it('parses canonical refs and returns null for legacy DIDs')`: `expect(parseRefString('PID:0C')).toEqual({ kind: 'PID', code: '0C' });` `expect(parseRefString('DID:0093')).toEqual({ kind: 'DID', code: '0093' });` `expect(parseRefString('IDE00193')).toBeNull();` `expect(parseRefString('pid:0c')).toBeNull();` `expect(refKey({ kind: 'PID', code: '0C' })).toBe('PID:0C');`
- `describe('readCode — CA4 (no session)')`
  - `it('throws NoActiveSessionError and does not touch the transport')`: `mockActiveSession = null;` -> `await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(NoActiveSessionError);` and `expect(mockSend).not.toHaveBeenCalled();`
- `describe('readCode — CA1 (identified PID, Mode 01)')`
  - `it('decodes 41 0C 1A F8 as 1726 rpm with the catalog formula')`: `mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));` -> result `toEqual({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] })`; and `expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x01, 0x0c]));` `expect(mockReadDataByIdentifier).not.toHaveBeenCalled();`
  - `it('decodes 41 0D 78 as 120 km/h')`: §5 fixture -> `toEqual({ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] })`.
- `describe('readCode — CA2 (VAG DID, equivalence with readSensor)')`
  - `it('DID:0093 returns EXACTLY the same as readSensor(IDE00193)')`: `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));` `const viaCode = await readCode({ kind: 'DID', code: '0093' });` `const viaLegacy = await readSensor('IDE00193');` `expect(viaCode).toEqual(viaLegacy);` `expect(viaCode).toEqual({ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] });` `expect(mockReadDataByIdentifier).toHaveBeenNthCalledWith(1, 'IDE00193');` `expect(mockSend).not.toHaveBeenCalled();`
- `describe('readCode — RF4 (raw without catalog)')`
  - `it('PID outside the catalog returns a raw DTO with rawHex')`: PID 1C fixture §5, full `toEqual` assertion.
  - `it('DID outside the catalog reads via raw 0x22 and returns a raw DTO')`: DID ABCD fixture §5, full `toEqual` assertion + `expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x22, 0xab, 0xcd]));` + `expect(mockReadDataByIdentifier).not.toHaveBeenCalled();`
  - `it('raw DID with a 7F negative response rejects UDSNegativeResponseError')`: `mockSend.mockResolvedValue(Buffer.from([0x7f, 0x22, 0x31]));` -> `rejects.toBeInstanceOf(UDSNegativeResponseError)`.
- `describe('readCode — CA3 (malformed)')`
  - `it('different PID echo rejects ProtocolError')`, `it('ELM327 NO DATA rejects Elm327Error')` (`mockSend.mockRejectedValue(new Elm327Error('ELM327: NO DATA (no response from ECU)'));`), `it('payload too short for the formula rejects InvalidSensorDataError')` (`Buffer.from([0x41, 0x0c, 0x1a])`), `it('code with invalid format rejects ProtocolError without touching the transport')` (`readCode({ kind: 'PID', code: 'ZZ' })` -> `rejects.toBeInstanceOf(ProtocolError)` and `mockSend` not called).
- `describe('readCodeByRef — dispatch (RF3/RF5)')`
  - `it('a canonical PID ref goes through connector.send')`: CA1 fixture, `await readCodeByRef('PID:0C')` -> `value === 1726` and handler not called.
  - `it('a legacy DID goes through readSensor/handler')`: `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));` `await readCodeByRef('IDE00193')` -> `did === 'IDE00193'`, `mockSend` not called.
- `describe('transport serialization (NFR concurrency, contract §2)')`
  - `it('two concurrent readCode calls do not overlap send(): the 2nd waits for the 1st')`:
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
  - `it('a failure in the queue does not block the next read')`: 1st `mockSend.mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))`, 2nd resolves fixture 0D; `p1` rejects (`await expect(p1).rejects.toBeInstanceOf(Elm327Error);`), `p2` resolves 120.
  - `it('readSensor and readCode share the same mutex')`: `mockReadDataByIdentifier.mockReturnValueOnce(first.promise)` (deferred), launch `readSensor('IDE00193')` and then `readCode({ kind: 'PID', code: '0D' })` (send resolves fixture 0D); after `await Promise.resolve()`, `expect(mockSend).not.toHaveBeenCalled();` resolve `first` with `Buffer.from([0x18])` -> both resolve and `mockSend` called 1 time.

### 6.3 `src/hooks/useLiveReadings.refs.test.ts`

Header: same pattern as `useLiveReadings.test.ts` (`renderHook`/`act` from `@testing-library/react-native`, `jest.useFakeTimers()` in `beforeEach`, `jest.useRealTimers()` in `afterEach`). For the default test the service module is mocked:

```ts
const mockReadCodeByRef = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (ref: string) => mockReadCodeByRef(ref)
}));
```

(Safe: the hook ONLY imports `readCodeByRef` from that module.)

- `it('polls mixed refs (canonical PID + legacy DID) and keys the state by the input string')`: injected `read` resolving `{ ...base, did: ref }` per ref; refs `['PID:0C', 'IDE00193']`; after `await act(async () => { await jest.advanceTimersByTimeAsync(1000); });` -> `result.current['PID:0C']` and `result.current.IDE00193` non-null; `expect(read).toHaveBeenCalledWith('PID:0C');` `expect(read).toHaveBeenCalledWith('IDE00193');`
- `it('CA3: the failure of one ref maps to null without taking down the others')`: injected `read`: rejects `new Error('ProtocolError')` for `'PID:0C'`, resolves a reading for `'IDE00193'` -> `result.current['PID:0C']` `toBeNull()`, `result.current.IDE00193` `toEqual(...)`.
- `it('the reads of a tick are sequential (not overlapping)')`: injected `read` that pushes `` `start:${ref}` ``, `await Promise.resolve()`, pushes `` `end:${ref}` `` and resolves; refs `['A', 'B']` (note: non-canonical refs are fine — `read` is injected); after the first tick -> `expect(order).toEqual(['start:A', 'end:A', 'start:B', 'end:B']);`
- `it('if a tick is still in flight, the following ones are skipped (inFlight guard)')`: injected `read` returning `new Promise<never>(() => {})` (never resolves); refs `['A', 'B']`; `await act(async () => { await jest.advanceTimersByTimeAsync(3500); });` -> `expect(read).toHaveBeenCalledTimes(1);` (only the 1st ref of the 1st tick; neither the 2nd ref nor new ticks).
- `it('without an injected read it uses readCodeByRef as default (RF5)')`: `mockReadCodeByRef.mockResolvedValue({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] });` `renderHook(() => useLiveReadings(['PID:0C']));` after one tick -> `expect(mockReadCodeByRef).toHaveBeenCalledWith('PID:0C');`

---

## 7. Pre-existing tests affected (grep evidence — lessons §35/§36)

Grep of ALL consumers of `SensorReadingResponseDTO`/`readSensor`/`useLiveReadings`/`.did` in `packages/mobile/src` and `packages/shared` (run on the real tree):

| File | How it consumes | Broken by 0033? |
|---|---|---|
| `src/services/sensor_reader.test.ts` | `readSensor` + store mock `{ handler }` (no `connector`) | **NO** — `readSensor` keeps its exact contract and DTO; its path only touches `session.handler` (the mutex is transparent per call); the 8 `toEqual` remain valid. NOT MODIFIED. |
| `src/hooks/useLiveReadings.test.ts` | hook with `read` ALWAYS injected, fake timers `advanceTimersByTimeAsync` | **NO** — the sequential tick resolves via microtasks inside `act`; the guard does not activate with mocks that resolve/reject instantly; unmount/clearInterval intact. NOT MODIFIED. |
| `src/screens/DashboardScreen.test.tsx` | `jest.mock('@/services/sensor_reader')` with its own `readSensor` factory | **NO** — DashboardScreen only imports `readSensor` (line 4); the mock factory still covers what is imported. |
| `src/screens/HomeScreen.test.tsx` / `TelemetryAdvancedScreen.test.tsx` | mock `@/hooks/useLiveReadings` entirely | **NO**. |
| `src/services/storage.test.ts` / `reading_retention.test.ts` / `useSensorHistory` | `SensorReadingResponseDTO` literals without `rawHex` | **NO** — `rawHex` is optional (additive). |
| Production screens (`HomeScreen.tsx:43`, `TelemetryAdvancedScreen.tsx:42`) | pass legacy DIDs `'IDE00193'...` | **NO** — `readCodeByRef` routes them to `readSensor` (byte-identical behaviour). Not touched (SPEC 0034). |
| `packages/backend` | shares `SensorReadingResponseDTO` | **NO** — optional additive field; the orchestrator runs the backend suite anyway (§9). |

**Conclusion: zero existing tests are modified in this cycle.** If Dev implements exactly §4, the previous suite stays green; any red in those files is a contract deviation, not a "legacy test to update".

---

## 8. Risks and mitigations (prescribed up front, lesson §4)

- **R1 — Corruption from concurrent send (CONFIRMED by code reading, §2)**: mitigated in this cycle with the `enqueueTransportOp()` mutex (exported after Review) + sequential tick + `inFlight` guard (§4.3/§4.4), with dedicated tests (§6.2 serialization, §6.3 guard). **Scoping (Review finding)**: mitigated for live reads AND for discovery — `discovery_runner.ts` wraps the `connector`/`handler` it injects into the scanners with wrappers whose `send`/`readDataByIdentifier` go through the same mutex (dedicated test in `discovery_runner.test.ts`); the scanners (`ObdPidScanner`/`UdsDidScanner`) still do not know about the queue by design (DRY decision §0.6). The transport is not touched.
- **R2 — Growing queue with slow reads**: bounded by design — each op expires (pipe 3s / UDSHandler 1s x 2) and the guard prevents queuing ticks on top of a live one. `DashboardScreen` (500ms, a single DID) can interleave at most 1 op per gap: acceptable.
- **R3 — Asymmetry of the `did` field** (`readCode('DID:0093')` -> `'IDE00193'`, unusual but deliberate): the hook state is keyed by the INPUT string (not by `dto.did`), so the UI does not notice; persistence gains historical continuity. Documented in §0.1; the 0034 UI must use the map key, not `dto.did`, to index.
- **R4 — `ReadonlyMap` iteration and TS target**: `catalogIndex().forEach(...)` prescribed (not `for...of` over the Map) so as not to depend on `downlevelIteration` in the Expo tsconfig.
- **R5 — Raw DID without UDSHandler retry/timeout**: raw 0x22 goes without retry (parity with `ObdPidScanner`, which has none either); the pipe's 3s timeout bounds it. The extended session is already open via `establishSession()` (`connection_session.ts:27`), so there is no `sessionOpen` check to replicate.
- **R6 — Module state in tests** (mutex + memoized translator): the §6.2 tests must settle every deferred within their test (rule written in §6.2). The memoized translator is pure/deterministic: no ordering risk.
- **R7 — Fixture at the wrong level**: mocking with ASCII (`'41 0C 1A F8\r>'`) at the connector level is forbidden — that is the pipe's level. Normative fixture table in §5.

---

## 9. Orchestrator steps

1. Launch Tests (§6) and Dev (§4) IN PARALLEL with this contract verbatim (disjoint files; Tests writes against the contract, not against green code).
2. Own verification (independent of self-reports): `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` **and** `cd packages/backend && ../../node_modules/.bin/jest.cmd --silent` (the shared DTO changed) + typecheck (`npx tsc --noEmit` in mobile or the equivalent script).
3. Review: point the prompt at the **correctness of the concurrency wiring** (mutex really wrapping ALL transport ops, hook guard/cleanup, no interval re-creation) — lesson §12; and at the fact that no existing test was touched.
4. **CA6 stays `[ ]` (manual, real hardware with the Vgate)** — note it in the SPEC on closing; it can be validated together with RF7/CA6 of SPEC 0024 in the same car session. This SPEC touches nothing native (zero changes in app.json/eas.json/gradle): no prebuild or new APK is needed for the headless cycle; the APK for CA6 comes from the existing pipeline.
5. Docs: mark `[x]` only RF/CA verified by tests (CA1-CA5); CA6 `[ ]` with a note of manual user verification (hard rule, lesson §32).
