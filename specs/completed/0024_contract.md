# Contrato de diseño — SPEC 0024 (Transporte BLE real en React Native — ELM327/UDS sin backend)

Convenciones confirmadas contra el código real de `packages/mobile`:
- Alias de imports `@/*` → `packages/mobile/src/*` **y** `@shared/*` → `packages/shared/src/*`, definidos en TRES sitios coherentes: `tsconfig.json` (`paths`), `babel.config.js` (`module-resolver` `alias`), y `jest.config.js` (`moduleNameMapper`). Copiar los ficheros del backend a `packages/mobile/src` **conservando su layout relativo** hace que sus imports `@/core/...` y `@/infrastructure/...` resuelvan sin tocar una sola línea de import (el alias `@/` apunta a `src/` igual que en backend).
- **Tests co-localizados**: `packages/mobile` NO usa `tests/unit/`. `jest.config.js` tiene `roots: ['<rootDir>/src']` y `testMatch: ['**/*.test.tsx','**/*.test.ts']`. Todos los tests van **junto al fichero que prueban**, con sufijo `.test.ts`. (Delta explícito frente a la lista "previsto" de la SPEC — ver §7.)
- `preset: 'jest-expo'`, con `coverageThreshold` global 80% en statements/branches/functions/lines y `collectCoverageFrom: ['src/**/*.{ts,tsx}', ...]` — esto obliga a un ajuste de config (ver §6, riesgo de cobertura).
- Los tests del backend `Elm327DeviceConnector`/`UDSHandler` **ya instancian estas clases con `new Clase(...)` directo, sin contenedor Inversify** (verificado en `packages/backend/tests/unit/elm327_device_connector.test.ts`). Esto prueba que las clases funcionan por construcción manual y que **quitar los decoradores no cambia el comportamiento observable**.

---

## 1. Decisión de ubicación por fichero (shared vs mobile-local)

**Decisión global: COPIAR TODO a `packages/mobile/src`, NADA a `packages/shared/src`.**

Justificación (vinculante, la SPEC RF6 "prefiere shared" pero choca con una restricción dura):
- Mover un fichero a `packages/shared/src` obligaría a **reescribir los imports del backend** para que backend importe desde shared en vez de su copia local (`@/...`). Eso es **tocar `packages/backend/src`**, prohibido por la Restricción Arquitectónica ("No se toca `packages/backend/src` … para no arriesgar la suite del backend ya verde"). Cambiar un import del backend cambia la resolución de módulos y el `moduleNameMapper` de su Jest → riesgo directo sobre la suite verde.
- `packages/shared` es hoy "zero logic, types only" (`main: src/index.ts`, sin deps de runtime). Meter lógica de protocolo + `buffer` + (potencialmente) `inversify` en shared rompe esa invariante y arrastra deps a un paquete que hoy no tiene ninguna.
- Es una SPEC tier spike/hardware: se prioriza la opción de menor riesgo (CLAUDE.md §4.2). Copiar a mobile satisface la restricción dura al 100% y mantiene la paridad de CA5.
- **Tradeoff aceptado y documentado**: backend y mobile tendrán copias divergentes de estos ficheros. Es deuda técnica conocida; una SPEC futura puede unificarlos en shared cuando se acepte tocar los imports del backend. No es objetivo de 0024.

| Fichero destino (mobile) | Origen (backend) | shared / mobile-local | Copia verbatim o adaptada | Razón |
|---|---|---|---|---|
| `src/core/interfaces/ble_byte_pipe.ts` | `core/interfaces/ble_byte_pipe.ts` | mobile-local | verbatim | Interfaz pura, sin deps. No a shared → evitar tocar imports backend. |
| `src/core/interfaces/device_connector.ts` | `core/interfaces/device_connector.ts` | mobile-local | verbatim | Interfaz pura. |
| `src/core/interfaces/protocol_handler.ts` | `core/interfaces/protocol_handler.ts` | mobile-local | verbatim | Interfaz pura (la usa `uds_handler`). |
| `src/core/interfaces/did_codec.ts` | `core/interfaces/did_codec.ts` | mobile-local | verbatim | Interfaz pura (la usan `uds_handler` y `did_codec`). |
| `src/core/exceptions/connection_error.ts` | `core/exceptions/connection_error.ts` | mobile-local | verbatim | Clase de error pura. |
| `src/core/exceptions/timeout_error.ts` | `core/exceptions/timeout_error.ts` | mobile-local | verbatim | Clase de error pura. |
| `src/core/exceptions/protocol_error.ts` | `core/exceptions/protocol_error.ts` | mobile-local | verbatim | Base de `Elm327Error`/`UDSError`/`UDSResponse`. |
| `src/core/exceptions/uds_error.ts` | `core/exceptions/uds_error.ts` | mobile-local | verbatim | Errores UDS (los usa `uds_handler` y `did_codec`). Importa `uds_nrc`. |
| `src/core/exceptions/parse_error.ts` | `core/exceptions/parse_error.ts` | mobile-local | verbatim | `InvalidDiagnosticIdentifierError` lo necesita `diagnostic_identifier`. |
| `src/core/constants/uds_nrc.ts` | `core/constants/uds_nrc.ts` | mobile-local | verbatim | `nrcMessage` para `UDSNegativeResponseError`. |
| `src/core/value_objects/diagnostic_identifier.ts` | `core/value_objects/diagnostic_identifier.ts` | mobile-local | verbatim | Lo usa `uds_handler.readDataByIdentifier`. |
| `src/core/value_objects/uds_response.ts` | `core/value_objects/uds_response.ts` | mobile-local | verbatim | Lo usa `uds_handler`. |
| `src/infrastructure/ble/elm327_codec.ts` | `infrastructure/ble/elm327_codec.ts` | mobile-local | verbatim | Funciones puras + `ELM327_PROMPT_BYTE` (lo usa el pipe). |
| `src/infrastructure/ble/elm327_errors.ts` | `infrastructure/ble/elm327_errors.ts` | mobile-local | verbatim | `Elm327Error`. |
| `src/infrastructure/uds_constants.ts` | `infrastructure/uds_constants.ts` | mobile-local | verbatim | Constantes UDS que usa `uds_handler`. |
| `src/infrastructure/did_codec.ts` | `infrastructure/did_codec.ts` | mobile-local | verbatim | `MapDidCodec` + `defaultDidMap` para el probe RF7 y CA5. |
| `src/infrastructure/ble/elm327_device_connector.ts` | `infrastructure/ble/elm327_device_connector.ts` | mobile-local | **ADAPTADA (quitar DI)** | Ver §2. Se quitan decoradores + import de `inversify`/`di_types`. |
| `src/infrastructure/uds_handler.ts` | `infrastructure/uds_handler.ts` | mobile-local | **ADAPTADA (quitar DI)** | Ver §2. |
| `src/infrastructure/ble/react_native_ble_byte_pipe.ts` | — | mobile-local | **NUEVO** | El pipe. Ver §4/§5. Ubicado en `infrastructure/ble` (no `services/ble`) para co-locarlo con el resto de infra BLE y espejar `noble_ble_byte_pipe.ts` del backend. Delta vs SPEC en §7. |

`di_types.ts` (backend) **NO se copia**: solo lo importaban las clases DI, y al quitar los decoradores desaparece esa dependencia.

---

## 2. Decisión de DI/Inversify: **quitar decoradores, constructor plano**

Aunque `inversify` (root `node_modules`) y `reflect-metadata` (`packages/mobile/node_modules`) están **resolubles**, la decisión es **(b) quitar los decoradores** en las copias mobile de `Elm327DeviceConnector` y `UDSHandler` e instanciarlas con constructor manual.

Justificación:
- La ruta DI en Hermes exige `import 'reflect-metadata'` como primer efecto, config de decoradores legacy en Babel (`@babel/plugin-proposal-decorators` legacy + class-properties) y `emitDecoratorMetadata` — fricción real y no probada, sobre una SPEC que ya carga el riesgo hardware/BLE. CLAUDE.md §4.2 manda "err toward the lower-risk option; don't introduce a second unproven dependency".
- Mobile **no tiene contenedor DI** en ningún sitio y no lo va a instanciar por contenedor: el probe/CA5 construyen a mano. Los tests del backend YA construyen estas clases con `new` directo → quitar decoradores es transparente.
- RF-NFR "sin modificar su lógica interna": quitar decoradores + los imports que solo servían a los decoradores **no toca la lógica** (cuerpo de métodos idéntico). Es la única edición permitida en estas dos copias, y se documenta aquí como decisión deliberada (no parche silencioso).

Cambios EXACTOS respecto al original (solo estas líneas):

`src/infrastructure/ble/elm327_device_connector.ts` — quitar líneas 1 y 12 del original:
- Eliminar `import { inject, injectable, unmanaged } from 'inversify';`
- Eliminar `import { TYPES } from '@/di_types';`
- Eliminar `@injectable()` sobre la clase.
- Constructor adaptado (quitar `@inject(...)` y `@unmanaged()`), firma resultante:

```typescript
export class Elm327DeviceConnector implements IDeviceConnector {
  private connected = false;

  constructor(
    private readonly pipe: BleBytePipe,
    private readonly options: Elm327ConnectorOptions = DEFAULT_ELM327_OPTIONS
  ) {}
  // ...resto del cuerpo IDÉNTICO al backend (isConnected/connect/disconnect/send/runAtCommand)
}
```
`Elm327ConnectorOptions`, `DEFAULT_ELM327_OPTIONS` y todo el resto se copian verbatim.

`src/infrastructure/uds_handler.ts` — quitar líneas 1 y 18 del original:
- Eliminar `import { inject, injectable, unmanaged } from 'inversify';`
- Eliminar `import { TYPES } from '@/di_types';`
- Eliminar `@injectable()` sobre la clase.
- Constructor adaptado, firma resultante:

```typescript
export class UDSHandler implements IProtocolHandler {
  private sessionOpen = false;

  constructor(
    private readonly connector: IDeviceConnector,
    private readonly codec: DidCodec,
    private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS
  ) {}
  // ...resto del cuerpo IDÉNTICO al backend (openSession/readDataByIdentifier/closeSession/helpers)
}
```
`UDSHandlerOptions`, `DEFAULT_UDS_OPTIONS` y el resto verbatim. El comentario `@unmanaged()` original se puede borrar o dejar como comentario inocuo; no debe quedar el decorador.

---

## 3. Disponibilidad de `Buffer` bajo Hermes/RN

Estado verificado: `buffer@5.7.1` **ya está resoluble** en `node_modules` raíz (dep transitiva del monorepo) y `base64-js` también. **No hace falta instalar nada nuevo.**

Decisión:
1. **En Jest (CA1–CA5): no hay nada que hacer.** Jest corre bajo Node, que provee `Buffer` global. Todo el código copiado que usa `Buffer` global compila y corre en verde sin polyfill. El núcleo determinista no está bloqueado por esto.
2. **En dispositivo real (Hermes, solo RF7): polyfill global en el entry-point**, no editando los ficheros copiados. En `packages/mobile/index.js` (o al inicio de `src/App.tsx`, antes de cualquier import que use `Buffer`) añadir:
   ```js
   import { Buffer } from 'buffer';
   // @ts-ignore
   global.Buffer = global.Buffer || Buffer;
   ```
   Así los ficheros copiados siguen usando `Buffer` global **sin tocar sus imports** (cumple "no reescribir la lógica"). En Node/Jest la asignación es no-op (ya existe).
3. **Declarar la dep explícitamente** en `packages/mobile/package.json` → `dependencies: { "buffer": "^5.7.1" }`. No instala nada nuevo (ya resoluble), solo formaliza la dependencia directa que introduce el polyfill. Es el mínimo cambio para higiene; se considera dentro del espíritu de "sin dependencias nuevas" (nada nuevo se descarga).

El pipe convierte con `Buffer` directamente: base64→bytes `Buffer.from(value, 'base64')`; bytes→base64 `data.toString('base64')`. `buffer@5.7.1` soporta ambos. (Alternativa `base64-js` descartada: `Buffer` es consistente con el resto del código y ya disponible.)

---

## 4. `ReactNativeBleBytePipeOptions` (forma exacta)

Espeja `NobleBleBytePipeOptions`, adaptando el modelo de conexión: `react-native-ble-plx` conecta **directamente por id/MAC** con `connectToDevice(id, {timeout})` — **no hay fase de scan manual por MAC** como en noble (`scanFor()` desaparece por completo). Por eso `scanTimeoutMs` se renombra a `connectTimeoutMs` (mismo tipo/semántica de "cuánto esperar a establecer el enlace").

```typescript
export interface ReactNativeBleBytePipeOptions {
  serviceUuid: string;            // p.ej. '0000fff0-0000-1000-8000-00805f9b34fb'
  rxCharacteristicUuid: string;   // notify (ECU -> app)   p.ej. '0000fff1-...'
  txCharacteristicUuid: string;   // write  (app -> ECU)   p.ej. '0000fff2-...'
  connectTimeoutMs: number;       // -> connectToDevice(id, { timeout: connectTimeoutMs })
  writeTimeoutMs: number;         // corte de writeAndRead si no llega el terminador
}
```

Valores canónicos que Tests debe usar (idénticos al test noble, para paridad):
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

## 5. `ReactNativeBleBytePipe` (clase completa — contrato exacto)

Fichero: `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`

Imports:
```typescript
import { BleManager, Device, Subscription, Characteristic, Service } from 'react-native-ble-plx';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ELM327_PROMPT_BYTE } from '@/infrastructure/ble/elm327_codec';
```

**Inyección de `BleManager`**: el pipe recibe el `BleManager` por constructor (DIP + testabilidad: el test le pasa un manager mockeado). Difiere de noble, que usa el singleton de módulo. La factory de RF7 hace `new BleManager()` y lo pasa.

Firma pública/privada completa:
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
  async close(): Promise<void>;                   // idempotente
  async writeAndRead(data: Buffer): Promise<Buffer>;

  private async findService(device: Device): Promise<Service | undefined>;
  private async findCharacteristics(
    device: Device
  ): Promise<{ rx: Characteristic | undefined; tx: Characteristic | undefined }>;
}

// helper de módulo (fuera de la clase), export para que Tests lo pueda referenciar si hace falta:
function uuidMatches(candidate: string, target: string): boolean;
```

### 5.1 `uuidMatches` (matching de UUID — determinista, especificado para que Tests y Dev coincidan)
`react-native-ble-plx` devuelve UUIDs 128-bit en minúsculas con guiones (`0000fff0-0000-1000-8000-00805f9b34fb`); las options pueden venir en forma corta (`fff0`) o larga. Regla:
```
normalize(u) = u.replace(/-/g, '').toLowerCase()
uuidMatches(candidate, target):
  a = normalize(candidate); b = normalize(target)
  return a === b || a.includes(b) || b.includes(a)
```
(La forma corta `fff0` es substring de la base 128-bit `0000fff000001000800000805f9b34fb`, por eso el `includes` bidireccional.)

### 5.2 `open(address)` — secuencia exacta
1. `const device = await this.manager.connectToDevice(address, { timeout: this.options.connectTimeoutMs })`.
   - Si rechaza (timeout/enlace): `throw new ConnectionError(\`No se pudo conectar al dispositivo BLE ${address} tras ${this.options.connectTimeoutMs}ms.\`, error)`.
2. `await device.discoverAllServicesAndCharacteristics()`.
3. `const service = await this.findService(device)` → `(await device.services()).find(s => uuidMatches(s.uuid, this.options.serviceUuid))`.
   - Si `!service`: `await this.manager.cancelDeviceConnection(device.id).catch(() => undefined)`; `throw new ConnectionError(\`BLE service ${this.options.serviceUuid} not found on ${address}.\`)`.  ← **misma redacción que noble.**
4. `const { rx, tx } = await this.findCharacteristics(device)` → sobre `await device.characteristicsForService(this.options.serviceUuid)` (o `service.characteristics()`), `rx = list.find(c => uuidMatches(c.uuid, rxCharacteristicUuid))`, `tx = list.find(c => uuidMatches(c.uuid, txCharacteristicUuid))`.
   - Si `!rx || !tx`: `cancelDeviceConnection(...).catch(() => undefined)`; `throw new ConnectionError(\`BLE RX/TX characteristics not found on ${address}.\`)`.  ← **misma redacción que noble.**
5. Suscribir notify persistente (un único listener que alimenta `pendingChunk`):
   ```typescript
   this.notifySubscription = device.monitorCharacteristicForService(
     this.options.serviceUuid,
     this.options.rxCharacteristicUuid,
     (error, characteristic) => {
       if (error || !characteristic?.value) return;              // errores del canal notify se ignoran (paridad noble)
       this.pendingChunk?.(Buffer.from(characteristic.value, 'base64'));
     }
   );
   ```
6. Registrar desconexión (equivalente a `peripheral.once('disconnect')` de noble):
   ```typescript
   this.disconnectSubscription = this.manager.onDeviceDisconnected(device.id, () => {
     this.openFlag = false;
   });
   ```
7. `this.device = device; this.openFlag = true;`

> Nota MTU/notify: `monitorCharacteristicForService` entrega un base64 por notificación; la acumulación a nivel `Buffer` ocurre en `writeAndRead` (no aquí). El listener persiste toda la vida del enlace; solo hay un `writeAndRead` en vuelo a la vez (ELM327 es request/response estricto).

### 5.3 `writeAndRead(data)` — cuerpo exacto (espeja noble líneas 85–113)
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
- Se fija `pendingChunk` **antes** de escribir (igual que noble), para no perder la respuesta.
- Tras TimeoutError el pipe queda usable (`openFlag` sigue `true`, `pendingChunk` limpiado) → CA3 (reintento posterior posible).

### 5.4 `close()` — idempotente (espeja noble 75–83)
```typescript
async close(): Promise<void> {
  if (!this.openFlag) return;                              // idempotente + close-before-open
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
- `Subscription.remove()` es síncrono (confirmado en la API de `react-native-ble-plx`).
- Guard `if (!this.openFlag) return` cubre CA4 (dos `close()` seguidos y `close()` antes de `open()`).

---

## 6. Tabla de errores por camino de fallo (oráculo para Tests)

| Camino | Tipo | Mensaje exacto |
|---|---|---|
| connect falla/timeout | `ConnectionError` | `No se pudo conectar al dispositivo BLE ${address} tras ${connectTimeoutMs}ms.` |
| servicio no encontrado | `ConnectionError` | `BLE service ${serviceUuid} not found on ${address}.` |
| RX/TX no encontradas | `ConnectionError` | `BLE RX/TX characteristics not found on ${address}.` |
| `writeAndRead` antes de `open` | `ConnectionError` | `ReactNativeBleBytePipe.writeAndRead() called before open().` |
| fallo de escritura | `ConnectionError` (con `cause`) | `BLE write failed.` |
| sin terminador en `writeTimeoutMs` | `TimeoutError` | (mensaje generado por `TimeoutError`: `Operation "BLE writeAndRead" timed out after ${writeTimeoutMs}ms.`) |

Los tests comprueban el **tipo** con `rejects.toBeInstanceOf(...)` (patrón del test noble); el mensaje es secundario salvo donde el texto es idéntico al de noble a propósito.

### 6.1 Ajuste de cobertura obligatorio en `jest.config.js` (riesgo real)
`collectCoverageFrom: ['src/**/*.{ts,tsx}']` + threshold global 80% haría **fallar la suite** por los ficheros copiados (value objects, exceptions, `did_codec`, `uds_handler`) cuyas ramas no se cubren íntegras en mobile. Estos ficheros **ya están 100% testeados en backend** — re-testearlos aquí es redundante. Dev debe añadir a `collectCoverageFrom` (excluye las copias, mantiene el pipe nuevo bajo cobertura):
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
`react_native_ble_byte_pipe.ts` **NO** se excluye (es el código nuevo, debe cubrirse por CA1–CA4).

---

## 7. Lista final de ficheros nuevos/copiados (supersede la lista "previsto" de la SPEC)

**Nuevos (código de producción):**
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.ts`  ← el pipe (contiene `ReactNativeBleBytePipeOptions` + `ReactNativeBleBytePipe`).

**Copiados verbatim:**
- `packages/mobile/src/core/interfaces/{ble_byte_pipe,device_connector,protocol_handler,did_codec}.ts`
- `packages/mobile/src/core/exceptions/{connection_error,timeout_error,protocol_error,uds_error,parse_error}.ts`
- `packages/mobile/src/core/constants/uds_nrc.ts`
- `packages/mobile/src/core/value_objects/{diagnostic_identifier,uds_response}.ts`
- `packages/mobile/src/infrastructure/ble/{elm327_codec,elm327_errors}.ts`
- `packages/mobile/src/infrastructure/{uds_constants,did_codec}.ts`

**Copiados con DI quitada (§2):**
- `packages/mobile/src/infrastructure/ble/elm327_device_connector.ts`
- `packages/mobile/src/infrastructure/uds_handler.ts`

**Tests (co-localizados en `src`, sufijo `.test.ts`):**
- `packages/mobile/src/infrastructure/ble/react_native_ble_byte_pipe.test.ts`  (CA1–CA4)
- `packages/mobile/src/infrastructure/ble/elm327_over_react_native.test.ts`  (CA5)

**Config:**
- `packages/mobile/package.json` → añadir `"buffer": "^5.7.1"` a `dependencies` (§3).
- `packages/mobile/jest.config.js` → exclusiones de `collectCoverageFrom` (§6.1).
- `packages/mobile/index.js` (o cabecera de `src/App.tsx`) → polyfill global de `Buffer` (§3). **Solo relevante para RF7/hardware**, no bloquea CA1–CA5.

**RF7 (diferido a sesión con hardware, NO se orquesta ahora):** un módulo de ensamblaje mínimo (equivalente móvil de `probe_vgate.ts`) y/o un botón en pantalla. Recomendación de forma (para que la sesión hardware no improvise):
```typescript
// packages/mobile/src/infrastructure/ble/vgate_stack.ts  (RF7, opcional/diferido)
export function createVgateStack(options: ReactNativeBleBytePipeOptions): UDSHandler {
  const pipe = new ReactNativeBleBytePipe(new BleManager(), options);
  const connector = new Elm327DeviceConnector(pipe);          // DEFAULT_ELM327_OPTIONS
  return new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
}
```
No es requisito de CA1–CA5; se lista como guía para la sesión hardware.

**Deltas explícitos frente a la SPEC "Archivos Afectados (previsto)":**
1. El pipe va en `infrastructure/ble/` (no `services/ble/`) — cohesión con el resto de infra BLE y espejo de `noble_ble_byte_pipe.ts`.
2. Tests co-localizados en `src/**` (no `tests/unit/`) — es la convención real de `packages/mobile` (jest `roots`/`testMatch`).
3. Se copian **más** ficheros de los que enumera la SPEC (cierre transitivo completo de `uds_handler`: `protocol_handler`, `did_codec` iface+impl, `diagnostic_identifier`, `uds_response`, `uds_error`, `parse_error`, `uds_nrc`, `uds_constants`, `protocol_error`). La SPEC solo listó un subconjunto.
4. `package.json` **sí** cambia (declara `buffer`); la SPEC lo daba como "posible: sin cambios".
5. `jest.config.js` cambia (exclusiones de cobertura) — no previsto en la SPEC pero necesario para no romper el gate del 80%.

---

## 8. Riesgos para Tests/Dev

1. **Mock de `react-native-ble-plx` ≠ mock de noble.** No hay EventEmitter de módulo; hay que `jest.mock('react-native-ble-plx')` y construir un fake de `BleManager` con: `connectToDevice(id,{timeout})` → `Promise<fakeDevice>`; `cancelDeviceConnection(id)` → `Promise`; `onDeviceDisconnected(id, cb)` → `{ remove: jest.fn() }`. El `fakeDevice` expone: `id`, `discoverAllServicesAndCharacteristics()` → `Promise<fakeDevice>`, `services()` → `Promise<[{uuid}]>`, `characteristicsForService(uuid)` → `Promise<[{uuid: rx},{uuid: tx}]>`, `monitorCharacteristicForService(svc,ch,listener)` → guarda `listener` y devuelve `{ remove: jest.fn() }`, `writeCharacteristicWithResponseForService(svc,ch,base64)` → `Promise`. Para emitir notify el test invoca el `listener` capturado con `(null, { value: Buffer.from('62 00\r>','ascii').toString('base64') })`.
2. **`BleManager` se inyecta por constructor** — el pipe se instancia `new ReactNativeBleBytePipe(fakeManager, OPTIONS)`. No hay singleton de módulo que resetear entre tests (más simple que noble).
3. **Notify entrega base64, no Buffer.** El mock DEBE codificar los chunks a base64 (`.toString('base64')`); el pipe los decodifica. CA2 (chunks fragmentados) = emitir 2–3 notifies con trozos base64 que decodifican a `'62 00'`, `' 93 18\r>'`, etc. El corte solo al ver `0x3E` en el `Buffer` acumulado.
4. **`transformIgnorePatterns`** de `jest.config.js` no lista `react-native-ble-plx`, pero al mockearlo con `jest.mock(...)` el módulo real no se carga → sin problema de transform ESM. No añadirlo a la whitelist.
5. **Fake timers para CA3** (timeout) y para el timeout de connect: mismo patrón que el test noble (`jest.useFakeTimers()`, adjuntar la aserción `rejects` ANTES de `advanceTimersByTimeAsync`, `finally { useRealTimers() }`) para evitar unhandled rejections.
6. **Cobertura global 80%** (§6.1): sin las exclusiones, la suite mobile FALLA aunque los tests nuevos pasen. Aplicar antes de correr.
7. **CA5 usa pipe mock plano, no el `ReactNativeBleBytePipe` real.** Espeja `buildMockPipe()` del backend (`jest.fn()` sobre `open/close/isOpen/writeAndRead`), inyectado en `new Elm327DeviceConnector(mockPipe)` → `new UDSHandler(connector, new MapDidCodec(defaultDidMap()))`. Guionizar respuestas: init AT → `'OK\r>'`; `openSession('extended')` envía `[0x10,0x03]`→`'50 03\r>'`; `readDataByIdentifier('IDE00193')` → didBytes `[0x00,0x93]`, request `[0x22,0x00,0x93]`→`'62 00 93 18\r>'`, resultado esperado `Buffer.from([0x18])` (`raw.subarray(3)`). Debe dar el MISMO resultado que el test de integración equivalente del backend.
8. **`Buffer` global**: en Jest existe (Node); el polyfill Hermes (§3) es solo para RF7. No añadir el polyfill a los tests ni depender de él en jest.
9. **`Device`/`Subscription`/`Service`/`Characteristic`** son tipos de `react-native-ble-plx`; bajo `jest.mock` son fakes, así que los tipos solo importan en compilación. Dev debe tipar el pipe contra la API real; Tests castea sus fakes con `as unknown as BleManager` (patrón del test noble).
