# SPEC 0028 — Contrato de Arquitectura (Pantalla de Ajustes on-device + descubrimiento de PIDs/DIDs, Fase 4)

Fase 4 mobile. Un solo tramo: portar `CodeDiscoveryService` + sus scanners a `packages/mobile/src`, persistir el catálogo descubierto en SQLite, y una pantalla `SettingsScreen` que orquesta el descubrimiento sobre la sesión BLE+UDS ya unificada (SPEC 0026).

Tests y Dev trabajan **en paralelo sobre ficheros disjuntos** (`*.test.ts(x)` co-localizados vs. `src/`) contra los contratos exactos de este documento — verde-a-la-primera. Convenciones confirmadas contra el código real (no supuestas):

- **Tests co-localizados**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. NO existe `tests/unit/`.
- Alias `@/*` → `packages/mobile/src/*`, `@shared/*` → `packages/shared/src/*`. Copiar del backend conservando layout relativo resuelve los `@/core/...` / `@/infrastructure/...` sin tocar imports (patrón SPEC 0024/0026).
- `preset:'jest-expo'`, `coverageThreshold` global 80%. `expo-sqlite` **NO** se auto-mockea: cada test que toque persistencia mockea `expo-sqlite` con el patrón EXACTO de `src/services/widget_repository.test.ts` (DDL auto-success + cola de resultados).
- `SQLite.SQLResultSet.rows._array` es la forma de fila (confirmado en `device_repository.ts`/`widget_repository.ts`). `rowsAffected` disponible.
- Mobile **NO usa Inversify**: SPEC 0024 ya estableció el patrón "de-decorar" (quitar `@injectable`/`@inject`/`@unmanaged`, constructor plano) en `uds_handler.ts` y `elm327_device_connector.ts`. Los scanners y el servicio se portan con esa misma transformación.
- `VgateStack = { connector: Elm327DeviceConnector; handler: UDSHandler }` (SPEC 0024). `handler.readDataByIdentifier(did)` devuelve `Buffer`; `connector.send(Buffer)` devuelve `Buffer`. Ambos consumidos por los scanners portados.
- `device_store.activeSession: VgateStack | null` (SPEC 0026) ya existe con selector `useDeviceStore(s => s.activeSession)`.

---

## 0. HALLAZGO DE PORTABILIDAD DE LOS SCANNERS (el punto de riesgo de la SPEC)

Verificado por grep de `fs`/`path`/`os`/`process`/`require` en los tres ficheros fuente:

| Fichero backend | Node-only imports | Portable | Adaptación exacta |
|---|---|---|---|
| `infrastructure/obd_pid_scanner.ts` | `inversify`, `@/di_types` | Sí | Quitar `@injectable()`, `@inject(TYPES.DeviceConnector)`, imports de `inversify`/`di_types`. Constructor plano `constructor(private readonly connector: IDeviceConnector)`. Método intacto. |
| `infrastructure/uds_did_scanner.ts` | `inversify`, `@/di_types` | Sí | Igual: quitar decoradores/`di_types`. Constructor plano `constructor(private readonly protocol: IProtocolHandler)`. Métodos intactos. |
| `application/services/code_discovery_service.ts` | `inversify`, `@/di_types`, `@/config` | Sí (con 1 extracción) | Quitar decoradores/`di_types`. Constructor plano de 3 params. **`@/config` NO se copia** (arrastra `winston` + `process.env`, node-only): `DiscoveryOptions`/`DEFAULT_DISCOVERY_OPTIONS` se extraen a un módulo nuevo `@/config/discovery_options` (ver §2). |

**Ningún scanner usa `fs`/`path`/`os`/`process`.** Sus únicas dependencias node-only son los decoradores Inversify — exactamente el mismo obstáculo que SPEC 0024 resolvió de-decorando `UDSHandler`. **Conclusión: portables, con la misma transformación mecánica ya probada.**

### Gap de hardware documentado (NO bloquea la entrega determinista — cierra CA9, que es manual)
`UdsDidScanner.scanRange` llama `protocol.readDataByIdentifier('IDE0000'..'IDE00FF')`. El `UDSHandler` vivo se construye con `new MapDidCodec(defaultDidMap())` (`vgate_stack.ts`), que **solo mapea 3 DIDs** (IDE00193/201/202). Para cualquier DID no mapeado, `readDataByIdentifier` lanza `UnknownDidError` **antes de llegar al bus**, y el scanner NO la clasifica (la propaga) → `discover()` rechazaría contra hardware real. Es el MISMO gap que el propio comentario del scanner backend documenta ("Real-hardware gap deferred to RF-HW: needs a numeric-passthrough codec"). **Impacto acotado:** la porción determinista (CA1/CA3, scanners mockeados) es correcta; **CA9 (manual, hardware) queda diferida** hasta añadir un codec numeric-passthrough — fuera de alcance de esta SPEC, coherente con "Reconciliación de alcance". Se documenta, no se resuelve aquí.

---

## 1. Value objects e interfaces portados VERBATIM (Dev — copia byte-idéntica)

Todos ya validados contra `parse_error.ts` de mobile, que **ya contiene** `InvalidDiscoveredCodeError` (líneas 29-36) — no re-copiar. `uds_error.ts` de mobile ya expone `UDSNegativeResponseError` con `.errorCode`; `timeout_error.ts` ya tiene `TimeoutError`. Copiar sin cambios:

| Destino (mobile) | Origen (backend) | Nota |
|---|---|---|
| `src/core/value_objects/discovered_code.ts` | idem | verbatim. Importa `InvalidDiscoveredCodeError` de `@/core/exceptions/parse_error` (ya existe). |
| `src/core/value_objects/discovery_report.ts` | idem | verbatim. |
| `src/core/interfaces/obd_pid_scanner.ts` | idem | verbatim. `IObdPidScanner.scanSupportedPids(signal?)`. |
| `src/core/interfaces/uds_did_scanner.ts` | idem | verbatim. Exporta `DidScanProgress`, `DidScanOptions`, `IUdsDidScanner`. |
| `src/core/interfaces/code_catalog_repository.ts` | idem | verbatim. `ICodeCatalogRepository { save(report); load(vehicleId, ecuAddress) }`. |

**Contratos exactos** (para que Tests escriba oráculos sin abrir el backend):

```ts
// discovered_code.ts
export type CodeKind = 'PID' | 'DID';
export type CodeStatus = 'SUPPORTED' | 'NOT_SUPPORTED' | 'LOCKED' | 'NEGATIVE' | 'INCONCLUSIVE';
export interface DiscoveredCodeProps {
  kind: CodeKind; id: string;            // hex mayúsc sin 0x: '0C' (PID), '0093' (DID)
  ecuAddress: string; status: CodeStatus;
  payloadLength?: number;                // SOLO si status==='SUPPORTED'
  sampleBytes?: number[];                // SOLO si status==='SUPPORTED', length===payloadLength
  nrc?: number;                          // SOLO si status==='NEGATIVE'|'LOCKED', 0-255
}
class DiscoveredCode {
  static create(props: DiscoveredCodeProps): DiscoveredCode;  // valida coherencia; lanza InvalidDiscoveredCodeError
  get kind/id/ecuAddress/status/payloadLength/sampleBytes/nrc;
  identityKey(): string;                 // `${kind}:${ecuAddress}:${id}`
  equals(other): boolean; toJSON(): DiscoveredCodeProps; static fromJSON(raw): DiscoveredCode;
}
// discovery_report.ts
export interface DiscoveryStats { scanned; supported; locked; inconclusive: number; }
class DiscoveryReport {
  static create(vehicleId: string, ecuAddress: string, codes: DiscoveredCode[]): DiscoveryReport;  // stats DERIVADOS
  get vehicleId/ecuAddress/codes(readonly DiscoveredCode[])/stats; toJSON(); static fromJSON(raw);
}
```

**Reglas de coherencia de `DiscoveredCode.create` (Tests las respeta al construir fixtures y al reconstruir en el repo):**
- `SUPPORTED` → OBLIGA `payloadLength:number>=0` **y** `sampleBytes:number[]` con `length===payloadLength`. Prohíbe `nrc`.
- `NEGATIVE` / `LOCKED` → OBLIGA `nrc` entero 0-255. Prohíbe `payloadLength`/`sampleBytes`.
- `NOT_SUPPORTED` / `INCONCLUSIVE` → prohíbe `payloadLength`, `sampleBytes` y `nrc` (todos `undefined`).

Cobertura: `!src/core/value_objects/**`, `!src/core/interfaces/**`, `!src/core/exceptions/**` ya están excluidos en `jest.config.js` → estos ficheros NO necesitan test propio (cubiertos en backend).

---

## 2. `src/config/discovery_options.ts` (NUEVO — Dev) — extracción portable

Reemplaza el import `@/config` del servicio (que en backend arrastra `winston`). Copia literal de las dos declaraciones de `packages/backend/src/config.ts` (líneas 49-60), sin nada más:

```ts
/** Diagnostic code discovery defaults (SPEC 0017/0028). Per-call operator decisions, NO process.env. */
export interface DiscoveryOptions {
  didRange: { start: number; end: number };
  delayMs: number;
  includePidScan: boolean;
  signal?: AbortSignal;
}
export const DEFAULT_DISCOVERY_OPTIONS: DiscoveryOptions = {
  didRange: { start: 0x0000, end: 0x00ff },
  delayMs: 30,
  includePidScan: true
};
```

---

## 3. Scanners portados (Dev — de-decorados)

### 3.1 `src/infrastructure/obd_pid_scanner.ts` (NUEVO)
Copia de backend con estos cambios EXACTOS y nada más:
- Borrar `import { inject, injectable } from 'inversify';` y `import { TYPES } from '@/di_types';`.
- Borrar la línea `@injectable()`.
- Constructor: `constructor(private readonly connector: IDeviceConnector) {}` (quitar `@inject(TYPES.DeviceConnector)`).
- Mantener imports de `IDeviceConnector`, `IObdPidScanner`, `ProtocolError` (todos existen en mobile). Cuerpos byte-idénticos.

Firma pública: `class ObdPidScanner implements IObdPidScanner { constructor(connector: IDeviceConnector); scanSupportedPids(signal?: AbortSignal): Promise<number[]> }`.

### 3.2 `src/infrastructure/uds_did_scanner.ts` (NUEVO)
Mismos cambios de-decorado. Constructor: `constructor(private readonly protocol: IProtocolHandler) {}`. Imports de `IProtocolHandler`, `IUdsDidScanner`+tipos, `DiscoveredCode`, `UDSNegativeResponseError`, `TimeoutError` — todos existen en mobile. Cuerpos idénticos (incluida la función `sleep`).

Firma pública: `class UdsDidScanner implements IUdsDidScanner { constructor(protocol: IProtocolHandler); scanRange(start, end, opts: DidScanOptions): Promise<DiscoveredCode[]> }`.

**Clasificación de NRC (oráculo verificable para Tests, leído del fuente):**
- éxito → `SUPPORTED`, `payloadLength=buf.length`, `sampleBytes=[...buf]`.
- `UDSNegativeResponseError` con `errorCode===0x31` → `NOT_SUPPORTED`.
- `errorCode===0x33` → `LOCKED`, `nrc=0x33`.
- otro `errorCode` → `NEGATIVE`, `nrc=errorCode`.
- `TimeoutError` → `INCONCLUSIVE`.
- cualquier otro error (p.ej. `UnknownDidError`) → **propaga** (no clasifica).

Cobertura: **excluir ambos scanners** en `jest.config.js` (§8) — son ports ya 100% cubiertos en backend, re-testarlos rompería el gate 80% (mismo criterio que la cadena ODX en SPEC 0026 §4.4).

---

## 4. `src/application/services/code_discovery_service.ts` (NUEVO — Dev, de-decorado, CUBIERTO por test)

De-decorar + cambiar el import de opciones. Cambios EXACTOS sobre la copia backend:
- Borrar `import { inject, injectable } from 'inversify';` y `import { TYPES } from '@/di_types';`.
- Cambiar `import { DiscoveryOptions, DEFAULT_DISCOVERY_OPTIONS } from '@/config';` → `from '@/config/discovery_options';`.
- Borrar `@injectable()`.
- Constructor plano (quitar los 3 `@inject(...)`):
```ts
constructor(
  private readonly pidScanner: IObdPidScanner,
  private readonly didScanner: IUdsDidScanner,
  private readonly repository: ICodeCatalogRepository
) {}
```
- Todo lo demás (métodos `discover`/`scanPids`/`buildDidOpts`/`merge`/`pickWinner`, la tabla `STATUS_PRIORITY`, `DEFAULT_ECU_ADDRESS='7E0'`, `DiscoverInput`) byte-idéntico.

Firma pública binding:
```ts
export interface DiscoverInput {
  vehicleId: string; ecuAddress?: string;          // default '7E0'
  options?: Partial<DiscoveryOptions>;
  onProgress?: (p: DidScanProgress) => void;
}
export class CodeDiscoveryService {
  constructor(pidScanner: IObdPidScanner, didScanner: IUdsDidScanner, repository: ICodeCatalogRepository);
  discover(input: DiscoverInput): Promise<DiscoveryReport>;
}
```

**Prioridad de fusión (STATUS_PRIORITY, del fuente — NO recalcular a mano):** `SUPPORTED=4 > LOCKED=3 > NEGATIVE=2 > NOT_SUPPORTED=1 > INCONCLUSIVE=0`. `pickWinner`: `fresh` gana si `PRIORITY[fresh] >= PRIORITY[existing]` (empate → fresh). Merge por `identityKey()`; el catálogo `previous` (de `repository.load`) se siembra primero, luego se sobre-escribe con los frescos según prioridad. **Nunca degrada** un `SUPPORTED` previo a un estado inferior fresco.

### 4.1 Test del servicio (`code_discovery_service.test.ts`, NUEVO — Tests) → CA1
Mockea las 3 interfaces con objetos planos (no Inversify). Casos mínimos:
- `discover({vehicleId:'v1'})` con `pidScanner.scanSupportedPids → [0x0C]`, `didScanner.scanRange → [DiscoveredCode DID 0093 SUPPORTED]`, `repository.load → null` → `report.codes` contiene PID `0C` + DID `0093`; `repository.save` llamado 1 vez con el report.
- **Fusión no-degradante:** `repository.load` devuelve un report previo con DID `0093` `SUPPORTED`; `didScanner.scanRange` devuelve el mismo `0093` `INCONCLUSIVE` → el merged conserva `SUPPORTED` (oráculo: `PRIORITY[INCONCLUSIVE]=0 < PRIORITY[SUPPORTED]=4`).
- **Onprogress pasa-a-través:** el `onProgress` que se pasa a `discover` se reenvía dentro de `buildDidOpts` a `scanRange` (assert que `scanRange` recibió `opts.onProgress === elCallback`).
- `includePidScan:false` en options → `pidScanner.scanSupportedPids` NO llamado.

---

## 5. Persistencia del catálogo — `discovered_codes` (RF2)

### 5.1 `src/db/schema.ts` (MODIFICADO — Dev) — añadir al final, sin tocar lo existente

> **DESVIACIÓN JUSTIFICADA vs. la lista literal de columnas de la SPEC** (`code, name nullable, status, last_seen_at`): esas 4 columnas **no bastan** para reconstruir un `DiscoveredCode` válido en `load()` — `DiscoveredCode.create` EXIGE `payloadLength`+`sampleBytes` para `SUPPORTED` y `nrc` para `NEGATIVE`/`LOCKED`, y `ICodeCatalogRepository.load` debe devolver un `DiscoveryReport` cuyos códigos pasen esa validación (CA2 = round-trip fiel). Por tanto la tabla persiste **todos** los campos de identidad+coherencia. **`name` NO se almacena**: es un dato de presentación que RF6 deriva en tiempo de render cruzando el `code` con `SENSOR_CATALOG` (§7) — guardarlo duplicaría y podría quedar stale. Esta es una corrección de fidelidad del contrato, no un cambio de alcance.

```ts
/** SPEC 0028: catálogo de códigos descubiertos por vehículo/ECU. Clave natural (vehicle_id, ecu_address, kind, id) = identityKey. */
export const DISCOVERED_CODES_TABLE = 'discovered_codes';
export const CREATE_DISCOVERED_CODES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${DISCOVERED_CODES_TABLE} (
    vehicle_id TEXT NOT NULL,
    ecu_address TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_length INTEGER,
    sample_bytes TEXT,
    nrc INTEGER,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (vehicle_id, ecu_address, kind, id)
  );
`;
export const CREATE_DISCOVERED_CODES_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${DISCOVERED_CODES_TABLE}_lookup
  ON ${DISCOVERED_CODES_TABLE} (vehicle_id, ecu_address);
`;
```
`sample_bytes` = JSON.stringify de `number[]` (o NULL). `payload_length`/`nrc` = INTEGER o NULL.

### 5.2 `src/db/database.ts` (MODIFICADO — Dev) — extender `initConnectionTables`
Añadir las 2 DDL nuevas al final de `initConnectionTables` (idempotente):
```ts
await execAsync(CREATE_DISCOVERED_CODES_TABLE_SQL);
await execAsync(CREATE_DISCOVERED_CODES_INDEX_SQL);
```
Añadir ambos nombres al import desde `@/db/schema`. Nada más cambia (las 3 DDL de 0026 se conservan).

### 5.3 `src/services/discovery_repository.ts` (NUEVO — Dev) — implementa `ICodeCatalogRepository`

Mismo patrón `execAsync`/`initConnectionTables`/`rows._array` que `widget_repository.ts`. Exporta funciones **y** un objeto singleton `discoveryRepository` que las agrupa como `ICodeCatalogRepository`:

```ts
import { execAsync, initConnectionTables } from '@/db/database';
import { DISCOVERED_CODES_TABLE } from '@/db/schema';
import { DiscoveredCode, DiscoveredCodeProps, CodeKind, CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';

interface DiscoveredCodeRow {
  kind: string; id: string; status: string;
  payload_length: number | null; sample_bytes: string | null; nrc: number | null;
}

/** Persiste el report completo para (vehicleId, ecuAddress): DELETE del par + INSERT por código. Lanza en fallo SQL. */
export async function saveDiscoveryReport(report: DiscoveryReport): Promise<void>;

/** Relee el catálogo persistido; null si no hay filas para el par o ante error SQL (resiliente, patrón loadPinnedWidgets). */
export async function loadDiscoveryReport(vehicleId: string, ecuAddress: string): Promise<DiscoveryReport | null>;

/** Singleton ICodeCatalogRepository que el CodeDiscoveryService recibe por inyección. */
export const discoveryRepository: ICodeCatalogRepository = {
  save: saveDiscoveryReport,
  load: loadDiscoveryReport,
};
```

**SQL exacto:**
- `saveDiscoveryReport(report)`:
  1. `await initConnectionTables();`
  2. `DELETE FROM discovered_codes WHERE vehicle_id = ? AND ecu_address = ?` params `[report.vehicleId, report.ecuAddress]`.
  3. Por cada `code` de `report.codes`, con `p = code.toJSON()` y `now = Date.now()`:
     ```sql
     INSERT INTO discovered_codes
       (vehicle_id, ecu_address, kind, id, status, payload_length, sample_bytes, nrc, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ```
     params `[report.vehicleId, report.ecuAddress, p.kind, p.id, p.status,
       p.payloadLength ?? null, p.sampleBytes ? JSON.stringify(p.sampleBytes) : null, p.nrc ?? null, now]`.
  - Fallo SQL → **propaga** (no traga): la pantalla lo captura y muestra error. (A diferencia de `widget_repository`, que traga; aquí la persistencia del catálogo es el propósito de la pantalla.)
- `loadDiscoveryReport(vehicleId, ecuAddress)`:
  1. `try { await initConnectionTables();`
  2. `SELECT kind, id, status, payload_length, sample_bytes, nrc FROM discovered_codes WHERE vehicle_id = ? AND ecu_address = ?` params `[vehicleId, ecuAddress]`.
  3. Si `rows._array.length === 0` → `return null`.
  4. Map cada fila → `DiscoveredCode.create(rowToProps(row))`; `DiscoveryReport.create(vehicleId, ecuAddress, codes)`. `return report;`
  5. `} catch { return null; }` (resiliente).
- `rowToProps(row: DiscoveredCodeRow): DiscoveredCodeProps` — **null → undefined** (crítico: `create` prohíbe campos presentes para estados que no los permiten):
  ```ts
  return {
    kind: row.kind as CodeKind, id: row.id, ecuAddress /* del scope */, status: row.status as CodeStatus,
    payloadLength: row.payload_length ?? undefined,
    sampleBytes: row.sample_bytes ? (JSON.parse(row.sample_bytes) as number[]) : undefined,
    nrc: row.nrc ?? undefined,
  };
  ```
  (ecuAddress no está en la fila SELECT porque ya se filtra por él; se toma del argumento.)

### 5.4 Test (`discovery_repository.test.ts`, NUEVO — Tests) → CA2
Mock `expo-sqlite` con el patrón de `widget_repository.test.ts`. Casos:
- **Round-trip SUPPORTED:** `save(report)` con un DID `0093` `SUPPORTED` payload `[0x01,0x02]` → verifica DELETE + 1 INSERT con params esperados (incluido `sample_bytes==='[1,2]'`, `payload_length===2`, `nrc===null`).
- **Reconstrucción:** `load('v1','7E0')` con `queueResult({rows:{_array:[{kind:'DID',id:'0093',status:'SUPPORTED',payload_length:2,sample_bytes:'[1,2]',nrc:null}]}})` → `report.codes[0]` es `DiscoveredCode` con `status==='SUPPORTED'`, `sampleBytes` `[1,2]`. (Valida null→undefined: no lanza `InvalidDiscoveredCodeError`.)
- **Vacío → null:** `load` con `_array:[]` → `null`.
- **NEGATIVE/LOCKED round-trip:** fila `status:'LOCKED', nrc:51, payload_length:null, sample_bytes:null` → reconstruye `LOCKED` con `nrc===51` (verifica que null→undefined en payload/sample no rompe la coherencia).
- Fallo SQL en `load` → `null` (resiliente). Fallo SQL en `save` → **rechaza** (propaga).

---

## 6. Orquestador de descubrimiento — `src/services/discovery_runner.ts` (NUEVO — Dev)

Seam fino entre la pantalla y la lógica de dominio (SRP + testabilidad). La pantalla NO construye scanners a mano.

```ts
import { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';

/** Vehículo único de la app (app mono-vehículo). Clave de persistencia del catálogo. */
export const LOCAL_VEHICLE_ID = 'seat-ibiza-6f';

/** Construye la pila de discovery sobre la sesión viva y ejecuta discover(). ≤20 líneas. */
export async function runDiscovery(
  session: VgateStack,
  onProgress: (p: DidScanProgress) => void
): Promise<DiscoveryReport> {
  const service = new CodeDiscoveryService(
    new ObdPidScanner(session.connector),
    new UdsDidScanner(session.handler),
    discoveryRepository
  );
  return service.discover({ vehicleId: LOCAL_VEHICLE_ID, onProgress });
}
```

### 6.1 Test (`discovery_runner.test.ts`, NUEVO — Tests)
`jest.mock('@/application/services/code_discovery_service')`, `jest.mock('@/infrastructure/obd_pid_scanner')`, `jest.mock('@/infrastructure/uds_did_scanner')`, `jest.mock('@/services/discovery_repository', () => ({ discoveryRepository: {} }))`. Verifica que `runDiscovery(fakeSession, onProgress)` construye `CodeDiscoveryService` con instancias de ambos scanners + el repo, y llama `discover` con `{ vehicleId: LOCAL_VEHICLE_ID, onProgress }`, devolviendo su resultado. (Cubre el fichero → no se excluye de coverage.)

---

## 7. Cruce code → nombre de sensor (RF6) — helper puro

`SENSOR_CATALOG` (`@/lib/sensor_catalog`) tiene DIDs con prefijo `IDE` (`'IDE00193'`). Los códigos DID descubiertos tienen `id` de 4-hex SIN prefijo (`'0093'`). El cruce debe normalizar. **No se crea catálogo nuevo**; se añade un helper puro dentro de `SettingsScreen.tsx` (o `@/lib/discovered_code_view.ts` si Dev prefiere aislarlo; recomendado aislarlo para test unitario):

### 7.1 `src/lib/discovered_code_view.ts` (NUEVO — Dev) — presentación pura
```ts
import { SENSOR_CATALOG } from '@/lib/sensor_catalog';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';

/** Etiqueta corta del código para la lista: PID → 'PID 0C'; DID → 'IDE0093'. */
export function codeLabel(code: DiscoveredCode): string {
  return code.kind === 'PID' ? `PID ${code.id}` : `IDE${code.id}`;
}

/** Nombre del sensor si el DID coincide con SENSOR_CATALOG (cruza id sin prefijo con did 'IDE####'), si no undefined. */
export function sensorNameForCode(code: DiscoveredCode): string | undefined {
  if (code.kind !== 'DID') return undefined;
  const entry = SENSOR_CATALOG.find((s) => s.did === `IDE${code.id}` || s.did.endsWith(code.id));
  return entry?.name;
}

/** Texto legible del chip de estado (español, para la UI). */
export const STATUS_LABELS: Record<CodeStatus, string> = {
  SUPPORTED: 'Soportado', LOCKED: 'Bloqueado', NEGATIVE: 'Negativo',
  NOT_SUPPORTED: 'No soportado', INCONCLUSIVE: 'Sin respuesta',
};
```

> **Nota de cruce (verificar con hardware, CA9):** `SENSOR_CATALOG` usa DIDs `IDE00193`/`IDE00201`/`IDE00202` (5 dígitos tras `IDE`), mientras el scanner numérico produce `id` de 4-hex (`0000`-`00FF`). El rango por defecto (`0x00`-`0xFF`) **no** alcanza `0x193`/`0x201`/`0x202`, así que en la práctica el cruce casi nunca acierta con el rango actual — el `endsWith(code.id)` es un best-effort. El nombre es decorativo (RF6 dice "si es un DID conocido"); su ausencia no rompe ninguna CA determinista. Se documenta como afinado de hardware.

### 7.2 Test (`discovered_code_view.test.ts`, NUEVO — Tests) → apoya CA5
`codeLabel` para PID/DID; `sensorNameForCode` devuelve nombre cuando el id casa con un DID del catálogo y undefined si no; `STATUS_LABELS` cubre los 5 estados.

---

## 8. Clipboard (RF7) — `src/services/clipboard.ts` (NUEVO — Dev) + DEPENDENCIA NUEVA

**Hallazgo:** no hay NINGUNA librería de clipboard instalada (`expo-clipboard` ausente de `node_modules` y de `package-lock.json`; `@react-native-clipboard/clipboard` ausente). El `Clipboard` de `react-native` fue **removido** en RN 0.72 (la versión de mobile) → no es viable.

**Decisión:** añadir `expo-clipboard` (compatible con Expo SDK 49 → `~4.3.1`) y aislarlo tras un wrapper de un solo sitio de import, para que la pantalla dependa de `@/services/clipboard` (testable/mockeable) y no de la lib directamente:

```ts
// src/services/clipboard.ts
import * as Clipboard from 'expo-clipboard';
/** Copia texto al portapapeles del sistema. Único punto de import de expo-clipboard. */
export async function copyToClipboard(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
```

- `packages/mobile/package.json` → `dependencies`: añadir `"expo-clipboard": "~4.3.1"`. Dev corre `npx expo install expo-clipboard` (o `npm install expo-clipboard@~4.3.1`) en la raíz.
- **RIESGO A SEÑALAR AL ORQUESTADOR (análogo al de los scanners):** es un módulo **nativo no cacheado**; en el entorno offline con bloqueos de admin documentados, la instalación **puede fallar**. Si falla, RF7/CA6 quedan bloqueadas pero el resto de la SPEC (RF1-RF6, CA1-CA5, CA7-CA8) es independiente y entregable. Verificar la instalación ANTES de dar RF7 por hecho.
- Cobertura: excluir `!src/services/clipboard.ts` en `jest.config.js` (wrapper de librería nativa, no testeable headless sin mock del módulo nativo).

### 8.1 Test (CA6) — se cubre desde `SettingsScreen.test.tsx`
`jest.mock('@/services/clipboard', () => ({ copyToClipboard: jest.fn() }))`; al pulsar `settings-copy-button` con un report presente → `copyToClipboard` llamado con `JSON.stringify(report.toJSON())`.

---

## 9. `src/screens/SettingsScreen.tsx` (NUEVO — Dev) — presentación pura (RF3-RF7)

Tokens Revlink desde el minuto 0 (`@/theme/tokens`) — cero hex crudos (lección SPEC 0027). `navigation` opcional para montar en tests (patrón HomeScreen/DiagnosticProbeScreen). Funciones ≤20 líneas.

```ts
export function SettingsScreen(props?: Partial<SettingsScreenProps>): React.JSX.Element;
```

**Estado / hooks:**
```ts
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const activeSession = useDeviceStore((s) => s.activeSession);
const [running, setRunning] = useState(false);
const [progress, setProgress] = useState<DidScanProgress | null>(null);
const [report, setReport] = useState<DiscoveryReport | null>(null);
const [error, setError] = useState<string | null>(null);
```
- **Montaje (una vez, `startedRef`):** `loadDiscoveryReport(LOCAL_VEHICLE_ID, '7E0').then(r => { if (r) setReport(r); })` — hidrata un catálogo previo (RF6). Nunca lanza (repo resiliente).
- **`handleDiscover` (guardado por `activeSession`):**
  ```ts
  if (!activeSession || running) return;
  setRunning(true); setError(null); setProgress(null);
  try {
    const result = await runDiscovery(activeSession, setProgress);
    setReport(result);
  } catch (e) {
    setError(e instanceof Error ? e.message : 'Fallo en el descubrimiento');
  } finally { setRunning(false); }
  ```
- **`handleCopy`:** `if (report) void copyToClipboard(JSON.stringify(report.toJSON()));`

**Estructura + testIDs vinculantes** (convención kebab por-pantalla, igual que `probe-*`):
- `<View testID="settings-screen" style={{flex:1, backgroundColor: colors.bg}}>` + `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />` (o cabecera propia; el stack ya da título/back — usar `AppHeader` para consistencia con Home).
- **Botón descubrir:** `<Pressable testID="settings-discover-button" disabled={running || !activeSession} onPress={handleDiscover}>` con label `running ? 'Descubriendo…' : 'Iniciar descubrimiento'`. Estilo `disabled` cuando `running || !activeSession` (patrón `probe-button`).
- **Sin conexión:** si `!activeSession` → `<Text testID="settings-no-connection-note">Conecta un dispositivo primero</Text>` (RF5/CA4).
- **Progreso (solo si `running` y `progress`):** `<View testID="settings-progress"><Text testID="settings-progress-label">{`${progress.scanned}/${progress.total} · ${progress.found} encontrados`}</Text></View>` (barra opcional).
- **Error (si `error`):** `<Text testID="settings-error">{error}</Text>`.
- **Resultados (si `report`):** `<View testID="settings-results-list">` → por cada `code` de `report.codes`:
  - `<View testID={`settings-result-${code.kind}-${code.id}`}>`:
    - `<Text testID={`settings-result-${code.kind}-${code.id}-label`}>{codeLabel(code)}</Text>`
    - nombre si hay: `{sensorNameForCode(code) && <Text testID={`settings-result-${code.kind}-${code.id}-name`}>{sensorNameForCode(code)}</Text>}`
    - chip: `<Text testID={`settings-result-${code.kind}-${code.id}-status`} style={statusChipStyle(code.status)}>{STATUS_LABELS[code.status]}</Text>`
- **Copiar (si `report`):** `<Pressable testID="settings-copy-button" onPress={handleCopy}><Text>Copiar lista (JSON)</Text></Pressable>`.

`handleNavigate` (menú del header): `if (target === 'Devices') navigation?.navigate('Devices'); if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced'); if (target === 'Home') navigation?.navigate('Home');` (Settings → no-op, ya estás en Settings).

### 9.1 Test (`SettingsScreen.test.tsx`, NUEVO — Tests) → CA3/CA4/CA5/CA6
Mocks: `jest.mock('@/services/discovery_runner')` (`runDiscovery` + `LOCAL_VEHICLE_ID`), `jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReport: jest.fn().mockResolvedValue(null) }))`, `jest.mock('@/services/clipboard')`. Reset del `device_store` en `beforeEach` (`activeSession`, `connectionStatus`).
- **CA4:** sin `activeSession` (store `null`) → `settings-discover-button` disabled; `settings-no-connection-note` presente; press no llama `runDiscovery`.
- **CA3:** set `activeSession` a un fake `{connector:{},handler:{}}` + `connectionStatus:'connected'`; `runDiscovery` mock que invoca su `onProgress({scanned:5,total:10,found:2})` y resuelve un `DiscoveryReport.create('seat-ibiza-6f','7E0',[código])`. Press botón → `runDiscovery` llamado con `(activeSession, fn)`; el botón queda disabled mientras corre (aserción sobre el estado in-flight, p.ej. `runDiscovery` con promesa pendiente); tras resolver, `settings-results-list` presente.
- **CA5:** el report contiene un DID cuyo `id` casa con `SENSOR_CATALOG` → la fila muestra `-name` con el nombre y `-status` con `STATUS_LABELS[status]`; un código sin match muestra chip pero no `-name`. Verifica chips de al menos 2 estados distintos (p.ej. SUPPORTED + LOCKED).
- **CA6:** con report presente, press `settings-copy-button` → `copyToClipboard` llamado con `JSON.stringify(report.toJSON())`.
- **RF6 hidratación:** `loadDiscoveryReport` resolviendo un report al montar → `settings-results-list` aparece sin pulsar el botón (test aparte con ese mock).

---

## 10. Navegación + activación del enlace "Ajustes" (RF3)

### 10.1 `src/navigation/types.ts` (MODIFICADO — Dev)
Añadir la ruta `Settings` a `RootStackParamList` y el tipo de props (mismo patrón que `TelemetryAdvanced`):
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined;
  Settings: undefined;                          // NUEVO
};
export type SettingsScreenProps = NativeStackScreenProps<RootStackParamList, 'Settings'>;
```

### 10.2 `src/navigation/RootNavigator.tsx` (MODIFICADO — Dev)
```ts
import { SettingsScreen } from '@/screens/SettingsScreen';
// ...tras el <Stack.Screen name="TelemetryAdvanced" .../>:
<Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Ajustes' }} />
```

### 10.3 `src/components/AppHeader.tsx` (MODIFICADO — Dev) — un solo cambio
Línea 36 de `HEADER_MENU_ITEMS`: `{ key: 'Settings', label: 'Ajustes', placeholder: true }` → `placeholder: false`. Ningún otro cambio (el `HeaderNavTarget` ya incluye `'Settings'`). Tras esto NINGÚN item queda placeholder.

### 10.4 `src/screens/HomeScreen.tsx` (MODIFICADO — Dev) — cablear navegación a Settings
En `handleNavigate` (línea 49-53) añadir: `if (target === 'Settings') navigation?.navigate('Settings');`. Nada más cambia.

### 10.5 Tests de navegación (Tests) → CA7
- **`AppHeader.test.tsx` (MODIFICADO):** el test data-driven (líneas 76-89) que asertaba el `-note` de los items placeholder ahora NO encuentra ninguno placeholder → se auto-adapta (todos los `-note` null), PERO el título/comentario "Ajustes remains a placeholder" queda **stale** y hay que actualizarlo. Añadir un caso nuevo: press `header-menu-item-Settings` → `onNavigate('Settings')` llamado + menú cerrado (clonando el caso de `TelemetryAdvanced`, líneas 102-108). Eliminar cualquier aserción de `header-menu-item-Settings-note`.
- **`HomeScreen.test.tsx` (MODIFICADO, mínimo):** añadir un caso: press `header-menu-trigger` → `header-menu-item-Settings` → `navigation.navigate` llamado con `'Settings'` (mismo patrón que el caso existente de `Devices`/`TelemetryAdvanced`). **Conserva** todas las aserciones previas. Los mocks de `usePinnedWidgets`/`useLiveReadings` ya existentes en ese fichero (SPEC 0026) se mantienen — no hace falta añadir mocks nuevos.

---

## 11. Cambios de configuración / dependencias

- `packages/mobile/package.json` → `dependencies`: añadir `"expo-clipboard": "~4.3.1"` (§8, **riesgo de instalación offline a verificar**). `zod` ya está (SPEC 0026). Dev corre `npx expo install expo-clipboard`.
- `packages/mobile/jest.config.js` → añadir a `collectCoverageFrom` (ports ya cubiertos en backend + wrapper nativo):
  ```js
  '!src/infrastructure/obd_pid_scanner.ts',
  '!src/infrastructure/uds_did_scanner.ts',
  '!src/services/clipboard.ts',
  ```
  (`code_discovery_service.ts`, `discovery_repository.ts`, `discovery_runner.ts`, `discovered_code_view.ts`, `config/discovery_options.ts`, `SettingsScreen.tsx` **NO** se excluyen → cubiertos por sus tests.)
- `tsconfig.json`: `resolveJsonModule`/`esModuleInterop` ya presentes (SPEC 0026) — no tocar.
- **No se toca** `packages/backend/src` (solo lectura/copia) ni `packages/backend/public`.

---

## 12. Plan fichero-por-fichero (Dev / Tests disjuntos)

### 12.1 Producción (Dev)
| Fichero | Acción |
|---|---|
| `src/core/value_objects/discovered_code.ts` | NUEVO (copia verbatim) |
| `src/core/value_objects/discovery_report.ts` | NUEVO (copia verbatim) |
| `src/core/interfaces/obd_pid_scanner.ts` | NUEVO (verbatim) |
| `src/core/interfaces/uds_did_scanner.ts` | NUEVO (verbatim) |
| `src/core/interfaces/code_catalog_repository.ts` | NUEVO (verbatim) |
| `src/config/discovery_options.ts` | NUEVO (extracción de config, §2) |
| `src/infrastructure/obd_pid_scanner.ts` | NUEVO (portado de-decorado, §3.1) |
| `src/infrastructure/uds_did_scanner.ts` | NUEVO (portado de-decorado, §3.2) |
| `src/application/services/code_discovery_service.ts` | NUEVO (portado de-decorado, §4) |
| `src/db/schema.ts` | MODIFICADO (+tabla discovered_codes, §5.1) |
| `src/db/database.ts` | MODIFICADO (+2 DDL en initConnectionTables, §5.2) |
| `src/services/discovery_repository.ts` | NUEVO (§5.3) |
| `src/services/discovery_runner.ts` | NUEVO (§6) |
| `src/lib/discovered_code_view.ts` | NUEVO (§7.1) |
| `src/services/clipboard.ts` | NUEVO (§8) |
| `src/screens/SettingsScreen.tsx` | NUEVO (§9) |
| `src/navigation/types.ts` | MODIFICADO (+Settings, §10.1) |
| `src/navigation/RootNavigator.tsx` | MODIFICADO (+Stack.Screen Settings, §10.2) |
| `src/components/AppHeader.tsx` | MODIFICADO (Settings placeholder→false, §10.3) |
| `src/screens/HomeScreen.tsx` | MODIFICADO (handleNavigate → Settings, §10.4) |
| `packages/mobile/package.json` | MODIFICADO (+expo-clipboard, §11) |
| `packages/mobile/jest.config.js` | MODIFICADO (3 exclusiones coverage, §11) |

### 12.2 Tests (Tests)
| Fichero | Acción | Cubre |
|---|---|---|
| `src/application/services/code_discovery_service.test.ts` | NUEVO | CA1 (fusión + onProgress + includePidScan) |
| `src/services/discovery_repository.test.ts` | NUEVO | CA2 (round-trip SQLite) |
| `src/services/discovery_runner.test.ts` | NUEVO | wiring runner |
| `src/lib/discovered_code_view.test.ts` | NUEVO | apoyo CA5 (label/name/status) |
| `src/screens/SettingsScreen.test.tsx` | NUEVO | CA3/CA4/CA5/CA6 + hidratación RF6 |
| `src/components/AppHeader.test.tsx` | MODIFICADO | CA7 (Settings ya no placeholder; press → onNavigate('Settings')) |
| `src/screens/HomeScreen.test.tsx` | MODIFICADO | CA7 (navigate('Settings')) + conserva todo lo previo |

**Disjunción Dev↔Tests:** Dev escribe SOLO `src/**` de producción + config; Tests escribe SOLO `*.test.ts(x)`. Ningún fichero en ambas columnas. Los `discovered_code.ts`/`discovery_report.ts`/interfaces portados NO llevan test en mobile (excluidos de coverage, cubiertos en backend).

---

## 13. Riesgos + qué NO se toca

1. **Instalación de `expo-clipboard` offline** (§8) — módulo nativo no cacheado; puede fallar en el entorno con bloqueos de admin. Mitigación: aislado tras `@/services/clipboard`; RF7/CA6 son la única parte dependiente; el resto es entregable sin ello. **Verificar la instalación antes de dar RF7 por hecho.**
2. **DID scan contra hardware real** (§0) — `MapDidCodec(defaultDidMap())` solo mapea 3 DIDs → `UnknownDidError` para DIDs no mapeados en el rango 0x00-0xFF. **CA9 (manual) diferida** hasta un codec numeric-passthrough (mismo gap que backend documenta). No afecta CA1/CA3 (scanners mockeados).
3. **Columnas de `discovered_codes`** (§5.1) — desviación justificada vs. la lista literal de la SPEC para lograr un round-trip fiel que pase la validación de `DiscoveredCode.create`. `name` NO se persiste (derivado en render, RF6).
4. **Cruce `IDE00193` (5-hex catálogo) vs `0093` (4-hex scanner)** (§7) — el nombre del sensor es best-effort/decorativo; su ausencia no rompe CA determinista.

**NO se toca (solo lectura/copia):** `packages/backend/src`, `packages/backend/public`. **NO se modifica** lógica de dominio: los scanners y el servicio se portan (de-decorar), no se reescriben.
