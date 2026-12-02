# Design contract: SPEC 0024 (Real BLE transport in React Native: ELM327/UDS without a backend)

Conventions confirmed against the real `packages/mobile` code:
- Import aliases `@/*` → `packages/mobile/src/*` **and** `@shared/*` → `packages/shared/src/*`, defined in THREE consistent places: `tsconfig.json` (`paths`), `babel.config.js` (`module-resolver` `alias`), and `jest.config.js` (`moduleNameMapper`). Copying the backend files to `packages/mobile/src` **keeping their relative layout** makes their `@/core/...` and `@/infrastructure/...` imports resolve without touching a single import line (the `@/` alias points to `src/` just like in the backend).
- **Co-located tests**: `packages/mobile` does NOT use `tests/unit/`. `jest.config.js` has `roots: ['<rootDir>/src']` and `testMatch: ['**/*.test.tsx','**/*.test.ts']`. All tests go **next to the file they test**, with the `.test.ts` suffix. (Explicit delta against the SPEC's "planned" list; see §7.)
- `preset: 'jest-expo'`, with a global 80% `coverageThreshold` on statements/branches/functions/lines and `collectCoverageFrom: ['src/**/*.{ts,tsx}', ...]`; this forces a config adjustment (see §6, coverage risk).
- The backend's `Elm327DeviceConnector`/`UDSHandler` tests **already instantiate these classes with a direct `new Class(...)`, without an Inversify container** (verified in `packages/backend/tests/unit/elm327_device_connector.test.ts`). This proves the classes work with manual construction and that **removing the decorators does not change the observable behavior**.

---

## 1. Location decision per file (shared vs mobile-local)

**Global decision: COPY EVERYTHING to `packages/mobile/src`, NOTHING to `packages/shared/src`.**

Justification (binding; SPEC FR6 "prefers shared" but collides with a hard constraint):
- Moving a file to `packages/shared/src` would force **rewriting the backend's imports** so that the backend imports from shared instead of its local copy (`@/...`). That means **touching `packages/backend/src`**, forbidden by the Architectural Constraint ("`packages/backend/src` is not touched … so as not to risk the already-green backend suite"). Changing a backend import changes module resolution and the `moduleNameMapper` of its Jest → direct risk to the green suite.
- `packages/shared` is today "zero logic, types only" (`main: src/index.ts`, no runtime deps). Putting protocol logic + `buffer` + (potentially) `inversify` into shared breaks that invariant and drags deps into a package that has none today.
- It is a spike/hardware tier SPEC: the lowest-risk option is prioritized (CLAUDE.md §4.2). Copying to mobile satisfies the hard constraint 100% and keeps AC5 parity.
- **Accepted and documented tradeoff**: backend and mobile will have diverging copies of these files. It is known technical debt; a future SPEC can unify them in shared once touching the backend's imports is accepted. It is not an objective of 0024.

| Destination file (mobile) | Origin (backend) | shared / mobile-local | Verbatim or adapted copy | Reason |
|---|---|---|---|---|
| `src/core/interfaces/ble_byte_pipe.ts` | `core/interfaces/ble_byte_pipe.ts` | mobile-local | verbatim | Pure interface, no deps. Not to shared → avoid touching backend imports. |
| `src/core/interfaces/device_connector.ts` | `core/interfaces/device_connector.ts` | mobile-local | verbatim | Pure interface. |
| `src/core/interfaces/protocol_handler.ts` | `core/interfaces/protocol_handler.ts` | mobile-local | verbatim | Pure interface (used by `uds_handler`). |
| `src/core/interfaces/did_codec.ts` | `core/interfaces/did_codec.ts` | mobile-local | verbatim | Pure interface (used by `uds_handler` and `did_codec`). |
| `src/core/exceptions/connection_error.ts` | `core/exceptions/connection_error.ts` | mobile-local | verbatim | Pure error class. |
| `src/core/exceptions/timeout_error.ts` | `core/exceptions/timeout_error.ts` | mobile-local | verbatim | Pure error class. |
| `src/core/exceptions/protocol_error.ts` | `core/exceptions/protocol_error.ts` | mobile-local | verbatim | Base of `Elm327Error`/`UDSError`/`UDSResponse`. |
| `src/core/exceptions/uds_error.ts` | `core/exceptions/uds_error.ts` | mobile-local | verbatim | UDS errors (used by `uds_handler` and `did_codec`). Imports `uds_nrc`. |
| `src/core/exceptions/parse_error.ts` | `core/exceptions/parse_error.ts` | mobile-local | verbatim | `InvalidDiagnosticIdentifierError` is needed by `diagnostic_identifier`. |
| `src/core/constants/uds_nrc.ts` | `core/constants/uds_nrc.ts` | mobile-local | verbatim | `nrcMessage` for `UDSNegativeResponseError`. |
| `src/core/value_objects/diagnostic_identifier.ts` | `core/value_objects/diagnostic_identifier.ts` | mobile-local | verbatim | Used by `uds_handler.readDataByIdentifier`. |
| `src/core/value_objects/uds_response.ts` | `core/value_objects/uds_response.ts` | mobile-local | verbatim | Used by `uds_handler`. |
| `src/infrastructure/ble/elm327_codec.ts` | `infrastructure/ble/elm327_codec.ts` | mobile-local | verbatim | Pure functions + `ELM327_PROMPT_BYTE` (used by the pipe). |
| `src/infrastructure/ble/elm327_errors.ts` | `infrastructure/ble/elm327_errors.ts` | mobile-local | verbatim | `Elm327Error`. |
| `src/infrastructure/uds_constants.ts` | `infrastructure/uds_constants.ts` | mobile-local | verbatim | UDS constants used by `uds_handler`. |
| `src/infrastructure/did_codec.ts` | `infrastructure/did_codec.ts` | mobile-local | verbatim | `MapDidCodec` + `defaultDidMap` for the FR7 probe and AC5. |
| `src/infrastructure/ble/elm327_device_connector.ts` | `infrastructure/ble/elm327_device_connector.ts` | mobile-local | **ADAPTED (remove DI)** | See §2. Decorators + the `inversify`/`di_types` import are removed. |
| `src/infrastructure/uds_handler.ts` | `infrastructure/uds_handler.ts` | mobile-local | **ADAPTED (remove DI)** | See §2. |
| `src/infrastructure/ble/react_native_ble_byte_pipe.ts` | — | mobile-local | **NEW** | The pipe. See §4/§5. Located in `infrastructure/ble` (not `services/ble`) to co-locate it with the rest of the BLE infra and mirror the backend's `noble_ble_byte_pipe.ts`. Delta vs SPEC in §7. |

`di_types.ts` (backend) is **NOT copied**: it was only imported by the DI classes, and removing the decorators removes that dependency.

---

## 2. DI/Inversify decision: **remove decorators, plain constructor**

Although `inversify` (root `node_modules`) and `reflect-metadata` (`packages/mobile/node_modules`) are **resolvable**, the decision is **(b) remove the decorators** in the mobile copies of `Elm327DeviceConnector` and `UDSHandler` and instantiate them with a manual constructor.

Justification:
- The DI route on Hermes requires `import 'reflect-metadata'` as the first effect, legacy decorator config in Babel (`@babel/plugin-proposal-decorators` legacy + class-properties) and `emitDecoratorMetadata`: real, unproven friction, on a SPEC that already carries the hardware/BLE risk. CLAUDE.md §4.2 says "err toward the lower-risk option; don't introduce a second unproven dependency".
- Mobile **has no DI container** anywhere and will not instantiate through a container: the probe/AC5 build by hand. The backend tests ALREADY build these classes with a direct `new` → removing decorators is transparent.
- NFR "without modifying their internal logic": removing decorators + the imports that only served the decorators **does not touch the logic** (method bodies identical). It is the only edit allowed in these two copies, and it is documented here as a deliberate decision (not a silent patch).

EXACT changes with respect to the original (only these lines):

`src/infrastructure/ble/elm327_device_connector.ts`: remove lines 1 and 12 of the original:
- Remove `import { inject, injectable, unmanaged } from 'inversify';`
- Remove `import { TYPES } from '@/di_types';`
- Remove `@injectable()` on the class.
- Adapted constructor (remove `@inject(...)` and `@unmanaged()`), resulting signature:

```typescript
export class Elm327DeviceConnector implements IDeviceConnector {
  private connected = false;

  constructor(
    private readonly pipe: BleBytePipe,
    private readonly options: Elm327ConnectorOptions = DEFAULT_ELM327_OPTIONS
  ) {}
  // ...rest of the body IDENTICAL to the backend (isConnected/connect/disconnect/send/runAtCommand)
}
```
`Elm327ConnectorOptions`, `DEFAULT_ELM327_OPTIONS` and everything else are copied verbatim.

`src/infrastructure/uds_handler.ts`: remove lines 1 and 18 of the original:
- Remove `import { inject, injectable, unmanaged } from 'inversify';`
- Remove `import { TYPES } from '@/di_types';`
- Remove `@injectable()` on the class.
- Adapted constructor, resulting signature:

```typescript
export class UDSHandler implements IProtocolHandler {
  private sessionOpen = false;

  constructor(
    private readonly connector: IDeviceConnector,
    private readonly codec: DidCodec,
    private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS
  ) {}
  // ...rest of the body IDENTICAL to the backend (openSession/readDataByIdentifier/closeSession/helpers)
}
```
`UDSHandlerOptions`, `DEFAULT_UDS_OPTIONS` and the rest verbatim. The original `@unmanaged()` comment may be deleted or left as a harmless comment; the decorator must not remain.

---

## 3. `Buffer` availability under Hermes/RN

Verified state: `buffer@5.7.1` is **already resolvable** in the root `node_modules` (transitive dep of the monorepo) and so is `base64-js`. **Nothing new needs to be installed.**

Decision:
1. **In Jest (AC1–AC5): nothing to do.** Jest runs under Node, which provides a global `Buffer`. All the copied code that uses global `Buffer` compiles and runs green without a polyfill. The deterministic core is not blocked by this.
2. **On a real device (Hermes, FR7 only): global polyfill in the entry point**, not by editing the copied files. In `packages/mobile/index.js` (or at the start of `src/App.tsx`, before any import that uses `Buffer`) add:
   ```js
   import { Buffer } from 'buffer';
   // @ts-ignore
   global.Buffer = global.Buffer || Buffer;
   ```
   This way the copied files keep using global `Buffer` **without touching their imports** (meets "do not rewrite the logic"). In Node/Jest the assignment is a no-op (it already exists).
3. **Declare the dep explicitly** in `packages/mobile/package.json` → `dependencies: { "buffer": "^5.7.1" }`. It installs nothing new (already resolvable), it only formalizes the direct dependency introduced by the polyfill. It is the minimum change for hygiene; it is considered within the spirit of "no new dependencies" (nothing new is downloaded).

The pipe converts with `Buffer` directly: base64→bytes `Buffer.from(value, 'base64')`; bytes→base64 `data.toString('base64')`. `buffer@5.7.1` supports both. (Alternative `base64-js` discarded: `Buffer` is consistent with the rest of the code and already available.)

---

## 4. `ReactNativeBleBytePipeOptions` (exact shape)

Mirrors `NobleBleBytePipeOptions`, adapting the connection model: `react-native-ble-plx` connects **directly by id/MAC** with `connectToDevice(id, {timeout})`; there is **no manual scan-by-MAC phase** as in noble (`scanFor()` disappears entirely). That is why `scanTimeoutMs` is renamed to `connectTimeoutMs` (same type/semantics of "how long to wait to establish the link").

```typescript
export interface ReactNativeBleBytePipeOptions {
  serviceUuid: string;            // e.g. '0000fff0-0000-1000-8000-00805f9b34fb'
  rxCharacteristicUuid: string;   // notify (ECU -> app)   e.g. '0000fff1-...'
  txCharacteristicUuid: string;   // write  (app -> ECU)   e.g. '0000fff2-...'
  connectTimeoutMs: number;       // -> connectToDevice(id, { timeout: connectTimeoutMs })
  writeTimeoutMs: number;         // cut-off of writeAndRead if the terminator does not arrive
}
```

Canonical values that Tests must use (identical to the noble test, for parity):
```typescript
const OPTIONS: ReactNativeBleBytePipeOptions = {
  serviceUuid: '0000fff0-0000-1000-8000-00805f9b34fb',
  rxCharacteristicUuid: '0000fff1-0000-1000-8000-00805f9b34fb',
  txCharacteristicUuid: '0000fff2-0000-1000-8000-00805f9b34fb',
  connectTimeoutMs: 1000,
  writeTimeoutMs: 1000
};
const ADDRESS = 'AA:BB:CC:DD:EE:FF';
```

---

## 5. `ReactNativeBleBytePipe` (full class: exact contract)

File: `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`

Imports:
```typescript
import { BleManager, Device, Subscription, Characteristic, Service } from 'react-native-ble-plx';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ELM327_PROMPT_BYTE } from '@/infrastructure/ble/elm327_codec';
```

**`BleManager` injection**: the pipe receives the `BleManager` through the constructor (DIP + testability: the test passes it a mocked manager). It differs from noble, which uses the module singleton. The FR7 factory does `new BleManager()` and passes it.

Full public/private signature:
```typescript
export class ReactNativeBleBytePipe implements BleBytePipe {
  private device: Device | undefined;
  private notifySubscription: Subscription | undefined;
  private disconnectSubscription: Subscription | undefined;
  private openFlag = false;
  private pendingChunk: ((chunk: Buffer) => void) | undefined;

  constructor(
    private readonly manager: BleManager,
    private readonly options: ReactNativeBleBytePipeOptions
  ) {}

  isOpen(): boolean;                              // return this.openFlag
  async open(address: string): Promise<void>;
  async close(): Promise<void>;                   // idempotent
  async writeAndRead(data: Buffer): Promise<Buffer>;

  private async findService(device: Device): Promise<Service | undefined>;
  private async findCharacteristics(
    device: Device
  ): Promise<{ rx: Characteristic | undefined; tx: Characteristic | undefined }>;
}

// module helper (outside the class), exported so Tests can reference it if needed:
function uuidMatches(candidate: string, target: string): boolean;
```

### 5.1 `uuidMatches` (UUID matching: deterministic, specified so that Tests and Dev agree)
`react-native-ble-plx` returns 128-bit UUIDs in lowercase with hyphens (`0000fff0-0000-1000-8000-00805f9b34fb`); the options may come in short form (`fff0`) or long form. Rule:
```
normalize(u) = u.replace(/-/g, '').toLowerCase()
uuidMatches(candidate, target):
  a = normalize(candidate); b = normalize(target)
  return a === b || a.includes(b) || b.includes(a)
```
(The short form `fff0` is a substring of the 128-bit base `0000fff000001000800000805f9b34fb`, hence the bidirectional `includes`.)

### 5.2 `open(address)`: exact sequence
1. `const device = await this.manager.connectToDevice(address, { timeout: this.options.connectTimeoutMs })`.
   - If it rejects (timeout/link): `throw new ConnectionError(\`No se pudo conectar al dispositivo BLE ${address} tras ${this.options.connectTimeoutMs}ms.\`, error)`.
2. `await device.discoverAllServicesAndCharacteristics()`.
3. `const service = await this.findService(device)` → `(await device.services()).find(s => uuidMatches(s.uuid, this.options.serviceUuid))`.
   - If `!service`: `await this.manager.cancelDeviceConnection(device.id).catch(() => undefined)`; `throw new ConnectionError(\`BLE service ${this.options.serviceUuid} not found on ${address}.\`)`.  ← **same wording as noble.**
4. `const { rx, tx } = await this.findCharacteristics(device)` → over `await device.characteristicsForService(this.options.serviceUuid)` (or `service.characteristics()`), `rx = list.find(c => uuidMatches(c.uuid, rxCharacteristicUuid))`, `tx = list.find(c => uuidMatches(c.uuid, txCharacteristicUuid))`.
   - If `!rx || !tx`: `cancelDeviceConnection(...).catch(() => undefined)`; `throw new ConnectionError(\`BLE RX/TX characteristics not found on ${address}.\`)`.  ← **same wording as noble.**
5. Subscribe the persistent notify (a single listener that feeds `pendingChunk`):
   ```typescript
   this.notifySubscription = device.monitorCharacteristicForService(
     this.options.serviceUuid,
     this.options.rxCharacteristicUuid,
     (error, characteristic) => {
       if (error || !characteristic?.value) return;              // notify channel errors are ignored (noble parity)
       this.pendingChunk?.(Buffer.from(characteristic.value, 'base64'));
     }
   );
   ```
6. Register disconnection (equivalent to noble's `peripheral.once('disconnect')`):
   ```typescript
   this.disconnectSubscription = this.manager.onDeviceDisconnected(device.id, () => {
     this.openFlag = false;
   });
   ```
7. `this.device = device; this.openFlag = true;`

> MTU/notify note: `monitorCharacteristicForService` delivers one base64 per notification; accumulation at `Buffer` level happens in `writeAndRead` (not here). The listener persists for the whole life of the link; there is only one `writeAndRead` in flight at a time (ELM327 is strict request/response).

### 5.3 `writeAndRead(data)`: exact body (mirrors noble lines 85–113)
```typescript
async writeAndRead(data: Buffer): Promise<Buffer> {
  if (!this.openFlag || !this.device) {
    throw new ConnectionError('ReactNativeBleBytePipe.writeAndRead() called before open().');
  }
  const device = this.device;

  return new Promise<Buffer>((resolve, reject) => {
    let accumulated = Buffer.alloc(0);
    const timer = setTimeout(() => {
      this.pendingChunk = undefined;
      reject(new TimeoutError(this.options.writeTimeoutMs, 'BLE writeAndRead'));
    }, this.options.writeTimeoutMs);

    this.pendingChunk = (chunk: Buffer) => {
      accumulated = Buffer.concat([accumulated, chunk]);
      if (accumulated.includes(ELM327_PROMPT_BYTE)) {   // 0x3E '>'
        clearTimeout(timer);
        this.pendingChunk = undefined;
        resolve(accumulated);
      }
    };

    device
      .writeCharacteristicWithResponseForService(
        this.options.serviceUuid,
        this.options.txCharacteristicUuid,
        data.toString('base64')
      )
      .catch((error: unknown) => {
        clearTimeout(timer);
        this.pendingChunk = undefined;
        reject(new ConnectionError('BLE write failed.', error));
      });
  });
}
```
- `pendingChunk` is set **before** writing (same as noble), so as not to lose the response.
- After a TimeoutError the pipe remains usable (`openFlag` stays `true`, `pendingChunk` cleared) → AC3 (a later retry is possible).

### 5.4 `close()`: idempotent (mirrors noble 75–83)
```typescript
async close(): Promise<void> {
  if (!this.openFlag) return;                              // idempotent + close-before-open
  this.notifySubscription?.remove();
  this.disconnectSubscription?.remove();
  if (this.device) {
    await this.manager.cancelDeviceConnection(this.device.id).catch(() => undefined);
  }
  this.openFlag = false;
  this.device = undefined;
  this.notifySubscription = undefined;
  this.disconnectSubscription = undefined;
}
```
- `Subscription.remove()` is synchronous (confirmed in the `react-native-ble-plx` API).
- The `if (!this.openFlag) return` guard covers AC4 (two consecutive `close()` and `close()` before `open()`).

---

## 6. Error table per failure path (oracle for Tests)

| Path | Type | Exact message |
|---|---|---|
| connect fails/timeout | `ConnectionError` | `No se pudo conectar al dispositivo BLE ${address} tras ${connectTimeoutMs}ms.` |
| service not found | `ConnectionError` | `BLE service ${serviceUuid} not found on ${address}.` |
| RX/TX not found | `ConnectionError` | `BLE RX/TX characteristics not found on ${address}.` |
| `writeAndRead` before `open` | `ConnectionError` | `ReactNativeBleBytePipe.writeAndRead() called before open().` |
| write failure | `ConnectionError` (with `cause`) | `BLE write failed.` |
| no terminator within `writeTimeoutMs` | `TimeoutError` | (message generated by `TimeoutError`: `Operation "BLE writeAndRead" timed out after ${writeTimeoutMs}ms.`) |

Tests check the **type** with `rejects.toBeInstanceOf(...)` (noble test pattern); the message is secondary except where the text is intentionally identical to noble's. (The connect-failure message is intentionally kept in Spanish, as in the code, since it can reach the user.)

### 6.1 Mandatory coverage adjustment in `jest.config.js` (real risk)
`collectCoverageFrom: ['src/**/*.{ts,tsx}']` + a global 80% threshold would make the suite **fail** because of the copied files (value objects, exceptions, `did_codec`, `uds_handler`) whose branches are not fully covered in mobile. These files are **already 100% tested in the backend**; re-testing them here is redundant. Dev must add to `collectCoverageFrom` (excludes the copies, keeps the new pipe under coverage):
```js
'!src/core/interfaces/**',
'!src/core/exceptions/**',
'!src/core/constants/**',
'!src/core/value_objects/**',
'!src/infrastructure/ble/elm327_codec.ts',
'!src/infrastructure/ble/elm327_errors.ts',
'!src/infrastructure/ble/elm327_device_connector.ts',
'!src/infrastructure/uds_handler.ts',
'!src/infrastructure/uds_constants.ts',
'!src/infrastructure/did_codec.ts',
```
`react_native_ble_byte_pipe.ts` is **NOT** excluded (it is the new code, it must be covered by AC1–AC4).

---

## 7. Final list of new/copied files (supersedes the SPEC's "planned" list)

**New (production code):**
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`  ← the pipe (contains `ReactNativeBleBytePipeOptions` + `ReactNativeBleBytePipe`).

**Copied verbatim:**
- `packages/mobile/src/core/interfaces/{ble_byte_pipe,device_connector,protocol_handler,did_codec}.ts`
- `packages/mobile/src/core/exceptions/{connection_error,timeout_error,protocol_error,uds_error,parse_error}.ts`
- `packages/mobile/src/core/constants/uds_nrc.ts`
- `packages/mobile/src/core/value_objects/{diagnostic_identifier,uds_response}.ts`
- `packages/mobile/src/infrastructure/ble/{elm327_codec,elm327_errors}.ts`
- `packages/mobile/src/infrastructure/{uds_constants,did_codec}.ts`

**Copied with DI removed (§2):**
- `packages/mobile/src/infrastructure/ble/elm327_device_connector.ts`
- `packages/mobile/src/infrastructure/uds_handler.ts`

**Tests (co-located in `src`, `.test.ts` suffix):**
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.test.ts`  (AC1–AC4)
- `packages/mobile/src/infrastructure/ble/elm327_over_react_native.test.ts`  (AC5)

**Config:**
- `packages/mobile/package.json` → add `"buffer": "^5.7.1"` to `dependencies` (§3).
- `packages/mobile/jest.config.js` → `collectCoverageFrom` exclusions (§6.1).
- `packages/mobile/index.js` (or the header of `src/App.tsx`) → global `Buffer` polyfill (§3). **Only relevant for FR7/hardware**, does not block AC1–AC5.

**FR7 (deferred to a session with hardware, NOT orchestrated now):** a minimal assembly module (mobile equivalent of `probe_vgate.ts`) and/or an on-screen button. Recommended shape (so that the hardware session does not improvise):
```typescript
// packages/mobile/src/infrastructure/ble/vgate_stack.ts  (FR7, optional/deferred)
export function createVgateStack(options: ReactNativeBleBytePipeOptions): UDSHandler {
  const pipe = new ReactNativeBleBytePipe(new BleManager(), options);
  const connector = new Elm327DeviceConnector(pipe);          // DEFAULT_ELM327_OPTIONS
  return new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
}
```
It is not a requirement of AC1–AC5; it is listed as a guide for the hardware session.

**Explicit deltas against the SPEC "Affected Files (planned)":**
1. The pipe goes in `infrastructure/ble/` (not `services/ble/`): cohesion with the rest of the BLE infra and mirror of `noble_ble_byte_pipe.ts`.
2. Tests co-located in `src/**` (not `tests/unit/`): it is the real convention of `packages/mobile` (jest `roots`/`testMatch`).
3. **More** files are copied than the SPEC lists (full transitive closure of `uds_handler`: `protocol_handler`, `did_codec` iface+impl, `diagnostic_identifier`, `uds_response`, `uds_error`, `parse_error`, `uds_nrc`, `uds_constants`, `protocol_error`). The SPEC only listed a subset.
4. `package.json` **does** change (declares `buffer`); the SPEC gave it as "possible: no changes".
5. `jest.config.js` changes (coverage exclusions): not foreseen in the SPEC but necessary so as not to break the 80% gate.

---

## 8. Risks for Tests/Dev

1. **The `react-native-ble-plx` mock ≠ the noble mock.** There is no module EventEmitter; you must `jest.mock('react-native-ble-plx')` and build a `BleManager` fake with: `connectToDevice(id,{timeout})` → `Promise<fakeDevice>`; `cancelDeviceConnection(id)` → `Promise`; `onDeviceDisconnected(id, cb)` → `{ remove: jest.fn() }`. The `fakeDevice` exposes: `id`, `discoverAllServicesAndCharacteristics()` → `Promise<fakeDevice>`, `services()` → `Promise<[{uuid}]>`, `characteristicsForService(uuid)` → `Promise<[{uuid: rx},{uuid: tx}]>`, `monitorCharacteristicForService(svc,ch,listener)` → stores `listener` and returns `{ remove: jest.fn() }`, `writeCharacteristicWithResponseForService(svc,ch,base64)` → `Promise`. To emit notify the test invokes the captured `listener` with `(null, { value: Buffer.from('62 00\r>','ascii').toString('base64') })`.
2. **`BleManager` is injected through the constructor**: the pipe is instantiated `new ReactNativeBleBytePipe(fakeManager, OPTIONS)`. There is no module singleton to reset between tests (simpler than noble).
3. **Notify delivers base64, not Buffer.** The mock MUST encode the chunks to base64 (`.toString('base64')`); the pipe decodes them. AC2 (fragmented chunks) = emit 2–3 notifies with base64 pieces that decode to `'62 00'`, `' 93 18\r>'`, etc. The cut happens only on seeing `0x3E` in the accumulated `Buffer`.
4. **`transformIgnorePatterns`** of `jest.config.js` does not list `react-native-ble-plx`, but when mocking it with `jest.mock(...)` the real module is not loaded → no ESM transform problem. Do not add it to the whitelist.
5. **Fake timers for AC3** (timeout) and for the connect timeout: same pattern as the noble test (`jest.useFakeTimers()`, attach the `rejects` assertion BEFORE `advanceTimersByTimeAsync`, `finally { useRealTimers() }`) to avoid unhandled rejections.
6. **Global 80% coverage** (§6.1): without the exclusions, the mobile suite FAILS even if the new tests pass. Apply before running.
7. **AC5 uses a plain mock pipe, not the real `ReactNativeBleBytePipe`.** It mirrors the backend's `buildMockPipe()` (`jest.fn()` over `open/close/isOpen/writeAndRead`), injected into `new Elm327DeviceConnector(mockPipe)` → `new UDSHandler(connector, new MapDidCodec(defaultDidMap()))`. Script the responses: init AT → `'OK\r>'`; `openSession('extended')` sends `[0x10,0x03]`→`'50 03\r>'`; `readDataByIdentifier('IDE00193')` → didBytes `[0x00,0x93]`, request `[0x22,0x00,0x93]`→`'62 00 93 18\r>'`, expected result `Buffer.from([0x18])` (`raw.subarray(3)`). It must give the SAME result as the backend's equivalent integration test.
8. **Global `Buffer`**: in Jest it exists (Node); the Hermes polyfill (§3) is only for FR7. Do not add the polyfill to the tests nor depend on it in jest.
9. **`Device`/`Subscription`/`Service`/`Characteristic`** are `react-native-ble-plx` types; under `jest.mock` they are fakes, so the types only matter at compile time. Dev must type the pipe against the real API; Tests casts its fakes with `as unknown as BleManager` (noble test pattern).
