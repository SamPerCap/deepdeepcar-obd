# SPEC 0026 — Contrato de Arquitectura (Telemetría en vivo on-device + unificación de conexión + grid ancable, mobile)

Fase 3 mobile. Dos capas fusionadas (decisión del usuario) con **secuenciación interna obligatoria**:

- **Capa A — Conexión (RF0-RF2)**: persistencia local de dispositivos (SQLite), sesión BLE+UDS unificada (`activeSession`), cierre de la cadena DID/ODX on-device. **Dev implementa y verifica esta capa PRIMERO.**
- **Capa B — Telemetría (RF3-RF7)**: `sensor_reader`, catálogo de presentación, grid ancable, vista avanzada, retema de componentes. Construye sobre la capa A ya cerrada.
- **RF7 (retema) es independiente de todo**: solo depende de `theme/tokens.ts` (ya estable). Dev puede hacerlo en paralelo desde el minuto 0.

Tests y Dev trabajan **en paralelo sobre ficheros disjuntos** (tests co-localizados `*.test.ts(x)` vs `src/`) contra los contratos exactos de este documento — verde-a-la-primera. Convenciones confirmadas contra el código real (no supuestas):

- **Tests co-localizados**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. NO existe `tests/unit/`.
- Alias `@/*` → `packages/mobile/src/*` y `@shared/*` → `packages/shared/src/*` en `tsconfig.json`/`babel.config.js`/`jest.config.js`. Copiar del backend conservando layout relativo hace resolver los `@/core/...`/`@/infrastructure/...` sin tocar imports (patrón SPEC 0024).
- `preset:'jest-expo'`, `coverageThreshold` global 80%. `expo-sqlite` **NO** se auto-mockea bajo jest-expo: cada test que toque persistencia mockea `expo-sqlite` con el patrón de `src/services/storage.test.ts` (§13.3).
- `@deepdeepcar/shared` exporta `SensorReadingResponseDTO { did; value; unit; withinRange; range:[number,number] }` — contrato de lectura que NO cambia (lo consumen `DashboardScreen`/`useSensorHistory`).
- `createVgateStack()` (SPEC 0024) **ya existe** en `src/infrastructure/ble/vgate_stack.ts` y devuelve `{ connector: Elm327DeviceConnector; handler: UDSHandler }` (tipo `VgateStack`). `handler.openSession('extended')` + `handler.readDataByIdentifier(did)` ya funcionan contra el mock de `react-native-ble-plx` de `0024_contract.md`.

---

## 0. Colisiones RF ↔ tests existentes — ficheros que se REESCRIBEN (responsabilidad de Tests)

Igual que 0025 §0.1: la capa A cambia la pila de conexión y la fuente de lectura, así que **tests que asertan la superficie ANTIGUA se reescriben**. No son regresiones — son actualizaciones legítimas del contrato. Lista cerrada (Tests NO toca ningún otro):

| Fichero de test | Acción | Motivo |
|---|---|---|
| `src/services/device_api.test.ts` | **ELIMINADO** | `device_api.ts` (HTTP/axios) se borra; lo sustituye `device_repository.test.ts` (§13). |
| `src/hooks/useConnection.test.ts` | **REESCRITO** | La pila pasa de `BLEScanner` → `createVgateStack()`. Mockea `@/infrastructure/ble/vgate_stack` + `@/services/device_repository` (§3.4). Preserva el comportamiento observable de montaje (auto-reconnect + guard cancelled). |
| `src/screens/DevicesScreen.test.tsx` | **REESCRITO** | `handleSelect` usa `createVgateStack()` + `openSession` + `saveDevice` local (§3.5). |
| `src/screens/DashboardScreen.test.tsx` | **REESCRITO** | `sensor_api` → `sensor_reader`: cambia el `jest.mock('@/services/sensor_api')` por `jest.mock('@/services/sensor_reader')` (§5.4). Todo lo demás del test se conserva. |
| `src/screens/HomeScreen.test.tsx` | **REESCRITO** | Home monta el grid + navega a TelemetryAdvanced. Añade mocks de `@/hooks/usePinnedWidgets` y `@/hooks/useLiveReadings` (§8.4/§11). Conserva TODAS las aserciones 0025 existentes (header, health cards, quick actions, alerts, SensorMenu, diagnostic-button). |
| `src/components/AppHeader.test.tsx` | **MODIFICADO** | El ítem `TelemetryAdvanced` deja de ser placeholder (§11.2): la aserción de su `-note 'Próximamente'` se elimina; se añade que pulsarlo llama `onNavigate('TelemetryAdvanced')`. |

> **Trampa principal:** Dev NO conserva las aserciones viejas de estos ficheros; Tests las reescribe. Tests NO reescribe ningún otro de los 23 ficheros de test. `sensor_catalog.test.ts` NO se toca (§6 crea un fichero de display SEPARADO, no modifica `sensor_catalog.ts`).

---

# CAPA A — CONEXIÓN (RF0-RF2)

## 1. Persistencia local — esquema SQLite exacto (RF0/RF5)

**Decisión: motor único `expo-sqlite`, reutilizando el fichero `coche.db` de SPEC 0007.** No se introduce `@react-native-async-storage/async-storage`. `storage.ts` (readings, SPEC 0007) **NO se toca** (su test mockea `./storage`). Se crea un módulo de acceso nuevo `src/db/database.ts` que abre el MISMO `DB_NAME` (`'coche.db'`) con su propio choke-point `execAsync` (dos `openDatabase('coche.db')` devuelven handles al mismo fichero — inocuo). `db/schema.ts` se EXTIENDE con las DDL nuevas (constantes exportadas).

### 1.1 `src/db/schema.ts` (MODIFICADO — Dev) — añadir al final, sin tocar lo existente

```ts
/** SPEC 0026: dispositivos emparejados (RF0). address = clave natural; id numérico para orden estable. */
export const PAIRED_DEVICES_TABLE = 'paired_devices';
export const CREATE_PAIRED_DEVICES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PAIRED_DEVICES_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    address TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    last_connected_at INTEGER NOT NULL
  );
`;
export const CREATE_PAIRED_DEVICES_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${PAIRED_DEVICES_TABLE}_last_connected
  ON ${PAIRED_DEVICES_TABLE} (last_connected_at);
`;

/** SPEC 0026: widgets anclados al grid de Home (RF5). `position` preserva el orden de anclaje. */
export const PINNED_WIDGETS_TABLE = 'pinned_widgets';
export const CREATE_PINNED_WIDGETS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PINNED_WIDGETS_TABLE} (
    did TEXT PRIMARY KEY,
    position INTEGER NOT NULL
  );
`;
```

### 1.2 `src/db/database.ts` (NUEVO — Dev) — choke-point compartido

```ts
import * as SQLite from 'expo-sqlite';
import { DB_NAME,
  CREATE_PAIRED_DEVICES_TABLE_SQL, CREATE_PAIRED_DEVICES_INDEX_SQL,
  CREATE_PINNED_WIDGETS_TABLE_SQL } from '@/db/schema';

const db = SQLite.openDatabase(DB_NAME);

/** Mismo patrón que storage.ts: promesa sobre executeSql (v11), rechaza en error (no traga). */
export function execAsync(sql: string, params?: (string | number)[]): Promise<SQLite.SQLResultSet>;

/** Idempotente. Crea paired_devices (+índice) y pinned_widgets. Llamar antes de cualquier lectura. */
export function initConnectionTables(): Promise<void>;
```

`execAsync` es byte-idéntico al de `storage.ts` líneas 25-42 (transaction → executeSql → resolve/reject). `initConnectionTables` corre las 3 DDL de §1.1 en secuencia.

---

## 2. `src/services/device_repository.ts` (NUEVO — Dev, REEMPLAZA `device_api.ts`)

`device_api.ts` (axios) se **ELIMINA**. Cero red. Firma exacta:

```ts
export type PairedDeviceType = 'BLE' | 'Serial' | 'WiFi';

/** Dispositivo emparejado persistido localmente (RF0). Reemplaza DeviceDTO para este flujo. */
export interface PairedDevice {
  address: string;
  name: string;
  type: PairedDeviceType;
  lastConnectedAt: number;   // epoch ms
}

export interface SaveDeviceInput {
  address: string;
  name: string;
  type: PairedDeviceType;
}

/** Lectura local ordenada por recencia (más reciente primero). initConnectionTables() se llama dentro. */
export function getSavedDevices(): Promise<PairedDevice[]>;

/** Upsert por address. Bumpea last_connected_at a `now`. Devuelve el registro persistido. */
export function saveDevice(input: SaveDeviceInput, now?: number): Promise<PairedDevice>;

/** Bumpea last_connected_at del address dado (recencia) y devuelve el registro. null si no existe. */
export function reconnectDevice(address: string, now?: number): Promise<PairedDevice | null>;
```

**SQL exacto:**
- `getSavedDevices`: `SELECT address, name, type, last_connected_at FROM paired_devices ORDER BY last_connected_at DESC` → map fila → `PairedDevice` (`last_connected_at` → `lastConnectedAt`).
- `saveDevice`:
  ```sql
  INSERT INTO paired_devices (address, name, type, last_connected_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(address) DO UPDATE SET
    name = excluded.name, type = excluded.type, last_connected_at = excluded.last_connected_at;
  ```
  (`now = now ?? Date.now()`). Luego devuelve `{ ...input, lastConnectedAt: now }`.
- `reconnectDevice`: `UPDATE paired_devices SET last_connected_at = ? WHERE address = ?`; si `rowsAffected === 0` → `return null`; si no, `SELECT ... WHERE address = ?` y devuelve la fila.

**Nota de compatibilidad con `useConnection`:** los llamadores solo usan `.address` y `.name` del elemento `[0]` de `getSavedDevices()` → `PairedDevice` cubre ambos. `DeviceDTO`/`CreateDeviceRequestDTO` de `@deepdeepcar/shared` dejan de importarse en mobile para este flujo.

---

## 3. Sesión unificada BLE+UDS (RF1)

### 3.1 `src/store/device_store.ts` (MODIFICADO — Dev) — campo `activeSession`

Añadir al `DeviceStoreState` y al `create(...)`, SIN tocar lo existente:

```ts
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
// ... dentro de DeviceStoreState:
  /** Sesión UDS viva (connector+handler) tras conectar. null = desconectado / sin sesión. */
  activeSession: VgateStack | null;
  setActiveSession: (session: VgateStack | null) => void;
// ... dentro del create initial state:
  activeSession: null,
  setActiveSession: (session) => set({ activeSession: session }),
```

**Consistencia entre pantallas:** `activeSession` es la única fuente de verdad. Las pantallas la leen por selector (`useDeviceStore(s => s.activeSession)`). `sensor_reader` (§5) la lee con `useDeviceStore.getState().activeSession` **en el momento de la llamada** (no captura una referencia vieja) → siempre ve el estado actual. Escritura siempre en pareja con `connectionStatus`:
- éxito de conexión → `setActiveSession({connector,handler})` + `setConnectionStatus('connected')`.
- fallo/error/desconexión → `setActiveSession(null)` + `setConnectionStatus('disconnected')`.

### 3.2 Helper de conexión compartido — `src/services/connection_session.ts` (NUEVO — Dev)

Para no duplicar la secuencia connect+openSession entre `useConnection` y `DevicesScreen` (SRP/DRY):

```ts
import { createVgateStack, VgateStack } from '@/infrastructure/ble/vgate_stack';

/**
 * Establece la pila completa: createVgateStack → connector.connect(address) →
 * handler.openSession('extended'). Devuelve la sesión viva. Lanza si connect
 * o openSession fallan (el llamador limpia activeSession + status).
 * `factory` inyectable para tests (default createVgateStack).
 */
export async function establishSession(
  address: string,
  factory: () => VgateStack = createVgateStack
): Promise<VgateStack>;
```

Cuerpo (≤20 líneas): `const stack = factory(); await stack.connector.connect(address); await stack.handler.openSession('extended'); return stack;`

### 3.3 `src/infrastructure/ble/did_codec.ts` fix — NO aplica aquí (ver §4). El grid/lectura usa `defaultDidMap()` con los 3 DIDs.

### 3.4 `src/hooks/useConnection.ts` (MODIFICADO — Dev) — firma preservada, pila cambiada

Se conserva EXACTAMENTE la firma pública `UseConnectionResult { error; reconnect }` y el comportamiento de montaje (auto-reconnect + guard `cancelled`). Cambia SOLO el interior de `runReconnect`: `new BLEScanner().connect(...)` → `establishSession(...)` + set de `activeSession`.

```ts
const runReconnect = useCallback(async (isCancelled: () => boolean): Promise<void> => {
  let savedDevices;
  try { savedDevices = await getSavedDevices(); } catch { return; }   // igual que hoy
  const mostRecent = savedDevices[0];
  if (!mostRecent || isCancelled()) { setConnectionStatus('disconnected'); return; }
  setConnectionStatus('connecting');
  try {
    const session = await establishSession(mostRecent.address);
    if (isCancelled()) { await session.connector.disconnect().catch(() => undefined); return; }
    setActiveSession(session);
    setConnectedDeviceName(mostRecent.name);
    setConnectionStatus('connected');
    void reconnectDevice(mostRecent.address);   // bump recencia, fire-and-forget
  } catch (connectError) {
    if (isCancelled()) return;
    setActiveSession(null);
    setConnectionStatus('disconnected');
    setError(connectError instanceof Error ? connectError : new Error(String(connectError)));
  }
}, [setConnectionStatus, setConnectedDeviceName, setActiveSession]);
```

Imports nuevos: `establishSession` de `@/services/connection_session`, `getSavedDevices`/`reconnectDevice` de `@/services/device_repository`, `setActiveSession` del store. Se ELIMINA el import de `@/services/ble_scanner` y `@/services/device_api`.

**Test reescrito (`useConnection.test.ts`):**
```ts
const mockConnect = jest.fn();
const mockOpenSession = jest.fn();
const mockDisconnect = jest.fn();
jest.mock('@/infrastructure/ble/vgate_stack', () => ({
  createVgateStack: () => ({
    connector: { connect: mockConnect, disconnect: mockDisconnect },
    handler: { openSession: mockOpenSession, readDataByIdentifier: jest.fn() },
  }),
}));
const mockGetSavedDevices = jest.fn();
const mockReconnectDevice = jest.fn();
jest.mock('@/services/device_repository', () => ({
  getSavedDevices: (...a: unknown[]) => mockGetSavedDevices(...a),
  reconnectDevice: (...a: unknown[]) => mockReconnectDevice(...a),
}));
```
Los 6 casos originales se re-expresan: "reconnects to most recent" → `expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF')` **y** `expect(mockOpenSession).toHaveBeenCalledWith('extended')`; "sets connecting while in flight" (openSession pendiente); "sets connected + activeSession no-null tras éxito" (nuevo, CA1); "disconnected si getSavedDevices vacío/rechaza"; "error en connect → disconnected + activeSession null". Reset de store en `beforeEach` incluyendo `activeSession: null`.

### 3.5 `src/screens/DevicesScreen.tsx` (MODIFICADO — Dev) — `handleSelect` con pila unificada

`handleSelect` cambia `scanner.connect(device.address)` por la pila UDS + persistencia local. `scanner` sigue usándose SOLO para `scan()`/`onDeviceFound`/`onError` (el escaneo no cambia). Nuevo cuerpo de `handleSelect`:

```ts
const setActiveSession = useDeviceStore((s) => s.setActiveSession);
// ...
const handleSelect = useCallback(async (device: ScannedDevice) => {
  selectDevice(device);
  setConnecting(true);
  setConnectionStatus('connecting');
  try {
    const session = await establishSession(device.address);
    setActiveSession(session);
    setConnectionStatus('connected');
    setConnectedDeviceName(device.name);
  } catch (error) {
    setActiveSession(null);
    setConnectionStatus('disconnected');
    setScanError(error instanceof Error ? error.message : 'Connection failed');
    setConnecting(false);
    return;
  }
  setConnecting(false);
  try { await saveDevice({ address: device.address, name: device.name, type: 'BLE' }); }
  catch { /* best-effort local persist; la conexión ya es correcta */ }
}, [selectDevice, setConnecting, setConnectionStatus, setConnectedDeviceName, setActiveSession]);
```

Imports: `establishSession` de `@/services/connection_session`, `saveDevice` de `@/services/device_repository`. Se ELIMINA import de `saveDevice` de `@/services/device_api`. El bloque `styles`/JSX de la lista NO cambia (nota: sus colores `#2f6fed`/`#666`/`#eee` quedan fuera de RF7 — DevicesScreen no está en el alcance de retema de esta SPEC; se documenta como deuda de una Fase futura, igual que en 0025 §10).

**Test reescrito (`DevicesScreen.test.tsx`):** mockea `@/infrastructure/ble/vgate_stack` (createVgateStack → {connector:{connect},handler:{openSession}}) + `@/services/device_repository` (saveDevice). Mantiene el mock de `@/services/ble_scanner` para `scan()`. Aserción de `handleSelect`: press fila → `mockConnect` + `mockOpenSession('extended')` llamados, `connectionStatus==='connected'`, `saveDevice` llamado con `{address,name,type:'BLE'}`.

---

## 4. Cadena DID/ODX on-device (RF2)

### 4.1 `src/infrastructure/did_codec.ts` (MODIFICADO — Dev) — completar `defaultDidMap()`

Añadir la entrada que falta. Fichero resultante:

```ts
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map<string, Buffer>([
    ['IDE00193', Buffer.from([0x00, 0x93])],
    ['IDE00201', Buffer.from([0x00, 0x01])],
    ['IDE00202', Buffer.from([0x00, 0x02])],
  ]);
}
```

> **DECISIÓN UNILATERAL (sanity-check del orquestador):** los 2 bytes de `IDE00202` **no tienen fuente de verdad** en el repo — el mapping DID→bytes es "source of truth: SPEC mocks, not hexCode arithmetic" (`did_codec.test.ts` backend), e `IDE00202` nunca estuvo mapeado en ningún sitio. Elijo `[0x00, 0x02]` por continuidad con `IDE00201 → [0x00,0x01]`. Es correcto para CA2/CA3 (Tests usan el MISMO valor en el eco del mock). El valor real del Vgate solo se confirma con hardware (CA12, manual) — si al conectar el dispositivo real `IDE00202` devuelve negativo/eco erróneo, se corrige aquí en 1 línea.

### 4.2 Puerto de la cadena ODX — ficheros a copiar de `packages/backend/src`

Mismo patrón que SPEC 0024 (copiar a `packages/mobile/src` conservando layout; los alias `@/` resuelven sin tocar imports). **`packages/backend/src` NO se modifica.**

| Destino (mobile) | Origen (backend) | Adaptación |
|---|---|---|
| `src/infrastructure/odx_translator.ts` | `infrastructure/odx_translator.ts` | **verbatim** |
| `src/infrastructure/odx_formula_schema.ts` | `infrastructure/odx_formula_schema.ts` | **verbatim** (usa `zod`, ya dep transitiva; declarar `"zod"` en `package.json`, §12) |
| `src/infrastructure/odx_formula_strategies.ts` | `infrastructure/odx_formula_strategies.ts` | **verbatim** |
| `src/infrastructure/odx_formulas.json` | `infrastructure/odx_formulas.json` | **verbatim** |
| `src/infrastructure/odx_formula_loader.ts` | `infrastructure/odx_formula_loader.ts` | **ADAPTADA** (única): `fs.readFileSync` → `import` estático del JSON |
| `src/core/exceptions/odx_error.ts` | `core/exceptions/odx_error.ts` | **verbatim** (extiende `ParseError`, ya copiado por 0024) |
| `src/core/value_objects/sensor_reading.ts` | `core/value_objects/sensor_reading.ts` | **verbatim** (`SensorValue`, extiende `InvalidSensorValueError` de `parse_error.ts` ya copiado por 0024) |

`parse_error.ts` (`InvalidSensorDataError`, `InvalidSensorValueError`) **ya está en `src/core/exceptions/`** (copiado por 0024) — reutilizar, no re-copiar. Verificar que la copia de 0024 incluye `InvalidSensorValueError`/`InvalidSensorDataError` (§13.5).

### 4.3 `src/infrastructure/odx_formula_loader.ts` (ADAPTADA) — forma exacta

Sustituye la lectura de disco por `import` estático (Metro empaqueta el JSON). Mantiene la validación Zod y el mismo error `InvalidFormulaConfigError`:

```ts
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import { ODXFormula, odxFormulaFileSchema } from '@/infrastructure/odx_formula_schema';
import odxFormulasJson from '@/infrastructure/odx_formulas.json';

/** Carga el catálogo ODX empaquetado por Metro (sin fs). Falla-rápido a InvalidFormulaConfigError. */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  const result = odxFormulaFileSchema.safeParse(odxFormulasJson);
  if (!result.success) throw new InvalidFormulaConfigError(summarizeZodError(result.error));
  return new Map(Object.entries(result.data));
}

function summarizeZodError(error: ZodError): string { /* idéntico al backend */ }
```

Se ELIMINAN `import fs`/`import path`, `DEFAULT_ODX_FORMULAS_PATH`, `readJsonFile`, el parámetro `filePath` y `toFormulaMap` (inlined). `tsconfig.json` de mobile debe permitir `resolveJsonModule` (verificar; si falta, añadirlo — cambio de config trivial, §12).

### 4.4 Coverage: excluir las copias verbatim en `jest.config.js` (Dev)

Añadir a `collectCoverageFrom` (mismas razones que 0024 §6.1 — ya 100% cubiertas en backend, re-testarlas rompería el gate 80%):
```js
'!src/infrastructure/odx_translator.ts',
'!src/infrastructure/odx_formula_schema.ts',
'!src/infrastructure/odx_formula_strategies.ts',
```
`odx_formula_loader.ts` (adaptado) **NO** se excluye → lo cubre su test (§13.5). `did_codec.ts` YA está excluido por 0024. `sensor_reader.ts` (nuevo) NO se excluye.

---

# CAPA B — TELEMETRÍA (RF3-RF7)

## 5. `src/services/sensor_reader.ts` (NUEVO — Dev, REEMPLAZA `sensor_api.ts`)

`sensor_api.ts` (axios) se **ELIMINA**. Lee del `UDSHandler` vivo + traduce con la cadena ODX. Devuelve el MISMO `SensorReadingResponseDTO` que consumía `sensor_api` (no rompe `DashboardScreen`/`useSensorHistory`).

```ts
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useDeviceStore } from '@/store/device_store';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

/** Error reconocible cuando no hay sesión UDS viva. Los consumidores lo mapean a "desconectado". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Singleton del traductor (catálogo cargado una vez). */
const translator = new ODXTranslator(loadOdxFormulas());

/**
 * Lee un DID de la sesión UDS activa y lo traduce a SensorReadingResponseDTO.
 * @throws NoActiveSessionError si device_store.activeSession es null.
 * Propaga cualquier error de UDS/ODX (TimeoutError, UnknownDidError, FormulaNotFoundError…)
 * al llamador, que decide la política (DashboardScreen → estado desconectado).
 */
export async function readSensor(did: string): Promise<SensorReadingResponseDTO> {
  const session = useDeviceStore.getState().activeSession;
  if (!session) throw new NoActiveSessionError();
  const raw = await session.handler.readDataByIdentifier(did);
  const sv = translator.parse(did, raw);
  return { did, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}
```

**Firma de reemplazo drop-in:** `readSensor(did)` tiene la misma forma que `getSensorReading(did)` de `sensor_api`. `DashboardScreen.tsx` cambia el import `getSensorReading` de `@/services/sensor_api` → `readSensor` de `@/services/sensor_reader` y renombra la llamada (§5.4). Todo lo demás de `DashboardScreen` intacto.

### 5.4 `src/screens/DashboardScreen.tsx` (MODIFICADO — Dev)
- Línea 4: `import { getSensorReading } from '@/services/sensor_api';` → `import { readSensor } from '@/services/sensor_reader';`
- Línea 102: `const r = await getSensorReading(sensor.did);` → `const r = await readSensor(sensor.did);`
- El `catch {}` de `refresh` (línea 107) ya mapea cualquier throw (incluido `NoActiveSessionError`) a `setConnected(false)` → CA4 sin cambios. Nada más cambia.
- **Test (`DashboardScreen.test.tsx` reescrito):** `jest.mock('@/services/sensor_api', ...)` → `jest.mock('@/services/sensor_reader', () => ({ readSensor: (...a) => mockReadSensor(...a), NoActiveSessionError: class extends Error {} }))`. El resto de casos (valor, alerta, reconnect en fallo) idénticos.

---

## 6. `src/lib/sensor_display_catalog.ts` (NUEVO — Dev) — metadatos de presentación (RF4)

**DECISIÓN (delta explícito frente al literal de RF4):** RF4 dice "extender `sensor_catalog.ts`". Lo implemento como **fichero separado** `sensor_display_catalog.ts` que importa el dominio de `sensor_catalog.ts` — mismo patrón que el web `sensor_display_catalog.js` y lo que exige la NFR "SRP: metadatos de presentación separados". Ventaja adicional: `sensor_catalog.ts` y su `sensor_catalog.test.ts` **NO se tocan** (siguen verdes). Forma vinculante (portada del web, valores idénticos):

```ts
import { SENSOR_CATALOG, type SensorCatalogEntry } from '@/lib/sensor_catalog';

export type VizKind = 'line' | 'gauge' | 'boolean';
export interface GaugeThreshold { limit?: number; state: 'ok' | 'warn' | 'danger'; text: string; }
export interface DisplayMeta {
  category: string;
  vizKind: VizKind;
  decimals: number;
  gaugeMax: number | null;               // techo del gauge; null para line/boolean
  thresholds: readonly GaugeThreshold[] | null;
}
export interface ResolvedDisplayMeta extends DisplayMeta, SensorCatalogEntry {}  // + did/name/unit/kind/min/max

export const MAX_WIDGETS = 3;
export const DEFAULT_PINNED: readonly string[] = ['IDE00193', 'IDE00201', 'IDE00202'];

export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = {
  IDE00193: { category: 'Climatización', vizKind: 'gauge', decimals: 1, gaugeMax: 30,
    thresholds: [ { limit: 18, state: 'ok', text: 'Normal' },
                  { limit: 25, state: 'warn', text: 'Elevada' },
                  { state: 'danger', text: 'Crítica' } ] },
  IDE00201: { category: 'Climatización', vizKind: 'line', decimals: 0, gaugeMax: null, thresholds: null },
  IDE00202: { category: 'Climatización', vizKind: 'boolean', decimals: 0, gaugeMax: null, thresholds: null },
};

/** DID → dominio + presentación. undefined si el DID no está en ambas fuentes. */
export function getDisplayMeta(did: string): ResolvedDisplayMeta | undefined;

/** ['Todos', ...categorías presentes en orden de aparición]. OCP: derivado del catálogo. */
export const ALL_CATEGORY = 'Todos';
export function listCategories(dids: readonly string[]): string[];

/** DIDs del catálogo que pasan el filtro. ALL_CATEGORY → todos. Función pura (CA7). */
export function filterByCategory(dids: readonly string[], category: string): string[];

/** Estado del botón anclar. (portado de telemetry_advanced.js) */
export type PinState = 'pinned' | 'available' | 'limit';
export function pinButtonState(did: string, pinned: readonly string[]): PinState;
export const PIN_LABELS: Record<PinState, string> = {
  pinned: 'Anclado ✓', available: 'Anclar a inicio', limit: 'Límite alcanzado',
};

/** Normaliza una lista de pinned: filtra DIDs sin DISPLAY_META, dedup, cap a MAX_WIDGETS. Nunca vacía → DEFAULT_PINNED. */
export function normalizePinned(dids: readonly string[]): string[];
```

`getDisplayMeta(did)`: `const meta = DISPLAY_META[did]; const entry = SENSOR_CATALOG.find(s=>s.did===did); if(!meta||!entry) return undefined; return { ...entry, ...meta };`
`filterByCategory`: `category===ALL_CATEGORY ? [...dids] : dids.filter(d => getDisplayMeta(d)?.category === category)`.
`pinButtonState`: `pinned.includes(did) ? 'pinned' : pinned.length>=MAX_WIDGETS ? 'limit' : 'available'`.
`normalizePinned`: `const valid = [...new Set(dids)].filter(d => DISPLAY_META[d]).slice(0,MAX_WIDGETS); return valid.length ? valid : [...DEFAULT_PINNED];`

---

## 7. Persistencia + estado reactivo de anclados (RF5/RF6/CA5/CA8)

Dos capas (SRP): SQLite = persistencia; Zustand = reactividad cross-pantalla (CA8 "sin recargar").

### 7.1 `src/services/widget_repository.ts` (NUEVO — Dev)
```ts
/** Lee los DIDs anclados (ORDER BY position). Vacío/error → DEFAULT_PINNED. Nunca lanza. */
export function loadPinnedWidgets(): Promise<string[]>;
/** Persiste la lista (DELETE + INSERT por posición, en una transacción). Nunca lanza. */
export function savePinnedWidgets(dids: string[]): Promise<void>;
```
- `loadPinnedWidgets`: `initConnectionTables()`; `SELECT did FROM pinned_widgets ORDER BY position ASC`; `normalizePinned(rows)`; en cualquier error → `[...DEFAULT_PINNED]` (resiliente, patrón `useSensorHistory`).
- `savePinnedWidgets`: `initConnectionTables()`; `DELETE FROM pinned_widgets`; por cada `(did, i)` → `INSERT INTO pinned_widgets (did, position) VALUES (?, ?)`; try/catch traga (log warn, no throw).

### 7.2 `src/store/widget_store.ts` (NUEVO — Dev) — estado reactivo puro
```ts
export interface WidgetStoreState {
  pinned: string[];                       // inicial = [...DEFAULT_PINNED] (grid renderiza aun sin hidratar)
  setPinned: (dids: string[]) => void;
  togglePin: (did: string) => void;       // respeta MAX_WIDGETS; unpin siempre permitido
}
```
`togglePin`: si está → quitar; si no y `pinned.length < MAX_WIDGETS` → añadir al final; si no → no-op. Estado inicial `pinned: [...DEFAULT_PINNED]`. NO toca SQLite (puro).

### 7.3 `src/hooks/usePinnedWidgets.ts` (NUEVO — Dev) — puente store↔SQLite
```ts
export interface UsePinnedWidgets {
  pinned: string[];
  toggle: (did: string) => void;          // actualiza store Y persiste (write-through)
  ready: boolean;
}
export function usePinnedWidgets(): UsePinnedWidgets;
```
- En montaje (una vez, `startedRef`): `loadPinnedWidgets().then(setPinned).finally(()=>setReady(true))`. Hidrata el store desde SQLite.
- `toggle(did)`: `togglePin(did)` (store) y tras el update `savePinnedWidgets(next)` (fire-and-forget). Devuelve `pinned` del store (reactivo) → Home y Advanced comparten estado sin recargar (CA8); SQLite garantiza supervivencia a remount/reinicio (CA5).
- Resiliente: fallos de SQLite degradan a solo-memoria (nunca lanza), patrón `useSensorHistory`.

### 7.4 `src/hooks/useLiveReadings.ts` (NUEVO — Dev, manual-verify para CA12)
```ts
export interface LiveReadingsState { [did: string]: SensorReadingResponseDTO | null; }
/** Sondea readSensor(did) para cada DID en `dids` cada `intervalMs` (default 1000). Sin activeSession → todos null (no-data). Limpia el intervalo al desmontar. `read` inyectable para tests. */
export function useLiveReadings(dids: readonly string[], intervalMs?: number,
  read?: (did: string) => Promise<SensorReadingResponseDTO>): LiveReadingsState;
```
Reusa el patrón `useAutoRefresh` (setInterval + cleanup). Mantiene un buffer por-DID opcional para `line` (últimos N valores) expuesto vía un `Record<did, number[]>` secundario si el grid lo necesita; MVP: el grid/row mantiene su propio buffer con `pushReading` (`@/lib/sensor_status`). La actualización viva es **verificación manual (CA12)**; headless solo se testea que sin sesión devuelve nulls y que limpia el intervalo.

---

## 8. `src/components/TelemetryWidgetGrid.tsx` (NUEVO — Dev) — grid ancable (RF5)

Presentación (casi) pura: recibe `pinned` + `readings`, resuelve meta internamente, **nunca renderiza más de `MAX_WIDGETS` tarjetas** y rellena huecos.

```ts
export interface TelemetryWidgetGridProps {
  pinned: string[];
  readings?: Record<string, SensorReadingResponseDTO | null>;   // default {}
  history?: Record<string, number[]>;                            // series para vizKind 'line'; default {}
  onUnpin?: (did: string) => void;
  onAddPress?: () => void;                                       // navega a TelemetryAdvanced (huecos)
}
export function TelemetryWidgetGrid(props: TelemetryWidgetGridProps): React.JSX.Element;
```

**Estructura:**
- `<View testID="telemetry-widget-grid">`.
- `const capped = pinned.slice(0, MAX_WIDGETS);` → por cada `did` con `meta = getDisplayMeta(did)` válido, `<TelemetryWidgetCard testID={`telemetry-widget-${did}`} meta reading history onUnpin/>`.
- Huecos: por cada índice `rendered..MAX_WIDGETS-1` → `<Pressable testID={`telemetry-widget-empty-${i}`} accessibilityRole="button" onPress={onAddPress}>` con label `'Añadir telemetría'`.
- CA5: como `capped` está limitado a 3 y los DIDs sin meta se saltan, **el nº de tarjetas ∈ [0,3]** aunque `pinned` traiga más (test defensivo con 5 entradas → 3 tarjetas, 0 huecos).

### 8.1 `src/components/TelemetryWidgetCard.tsx` (NUEVO — Dev) — render por vizKind
```ts
export interface TelemetryWidgetCardProps {
  testID: string;
  meta: ResolvedDisplayMeta;
  reading: SensorReadingResponseDTO | null;
  history?: number[];
  onUnpin?: () => void;
}
```
- `<View testID={testID} style={card}>` (fondo `colors.surface`, borde `colors.border`, `radii.md`, padding `spacing.lg`).
  - Cabecera: `<Text style={{color: colors.fg, fontFamily: fonts.display}}>{meta.name}</Text>` + botón `<Pressable testID={`${testID}-unpin`} onPress={onUnpin}><Text>Anclado ✓</Text></Pressable>` (si `onUnpin`).
  - Cuerpo por `meta.vizKind`:
    - `'gauge'` → `<Gauge value={reading?.value ?? meta.min ?? 0} min={meta.min ?? 0} max={meta.gaugeMax ?? meta.max ?? 0} unit={meta.unit} />`.
    - `'line'` → `<LineChart points={history ?? []} min={meta.min ?? 0} max={meta.max ?? 25} />` + chip de valor `reading?.value ?? '—'`.
    - `'boolean'` → `<BooleanIndicator value={reading?.value ?? 0} label={meta.name} />`.
  - Estado no-data: cuando `reading == null`, gauge/line muestran su fallback ya existente (`--`/svg vacío); boolean → OFF. Sin crash (CA4).

**Todos los componentes de viz consumidos aquí están retemados (RF7, §10)** → ningún color de la paleta antigua (CA6).

### 8.4 Tests del grid (`TelemetryWidgetGrid.test.tsx`, NUEVO — Tests)
- CA5 defensivo: `pinned=['IDE00193','IDE00201','IDE00202','IDE00193','X']` → `queryAllByTestId(/^telemetry-widget-(?!empty)/)` length `=== 3`; 0 huecos.
- Con `pinned=['IDE00193']` → 1 tarjeta + 2 huecos (`telemetry-widget-empty-1`, `-empty-2`); press hueco → `onAddPress` llamado.
- CA6: `getByTestId('telemetry-widget-IDE00193')` contiene `gauge`; `-IDE00201` contiene `line-chart`; `-IDE00202` contiene `boolean-indicator`. Aserción de estilos: ninguno con `#2f6fed`/`#333`/`#2e7d32`/`#9e9e9e`/`#fff` (patrón CA1 de 0025).

---

## 9. `src/screens/TelemetryAdvancedScreen.tsx` (NUEVO — Dev) — vista avanzada (RF6)

Lista completa del catálogo + chips de filtro + anclar/desanclar por fila (mismo estado que Home vía `usePinnedWidgets`) + modal de gráfica ampliada para `line`.

```ts
export function TelemetryAdvancedScreen(
  props?: Partial<TelemetryAdvancedScreenProps>
): React.JSX.Element;
```
(navigation opcional → montable en tests sin navegador, patrón HomeScreen/DashboardScreen).

**Estado local:** `activeCat: string` (`useState(ALL_CATEGORY)`); `expandedDid: string | null` (modal). `pinned`/`toggle` de `usePinnedWidgets()`. `readings` de `useLiveReadings(SENSOR_CATALOG.map(s=>s.did))`.

**Estructura:**
- `<View testID="telemetry-advanced-screen" style={{flex:1, backgroundColor: colors.bg}}>` + `<AppHeader .../>` opcional (o cabecera propia — el header de stack ya da título/back; usar cabecera simple).
- **Chips de filtro** `<View testID="adv-filters">`: por cada `cat` de `listCategories(dids)` → `<Pressable testID={`adv-filter-${cat}`} onPress={()=>setActiveCat(cat)} style={cat===activeCat ? chipActive : chip}><Text>{cat}</Text></Pressable>`.
- **Lista** `<ScrollView testID="adv-sensor-list">`: `filterByCategory(dids, activeCat)` → por cada `did` con `meta`:
  - `<View testID={`adv-row-${did}`}>`:
    - Info: `<Text testID={`adv-row-${did}-category`}>{meta.category}</Text>` + `<Text>{meta.name}</Text>`.
    - Viz (reusa `TelemetryWidgetCard` cuerpo o inline): gauge/line/boolean con `readings[did]`. Para `line`, botón `<Pressable testID={`adv-expand-${did}`} onPress={()=>setExpandedDid(did)}><Text>Ampliar</Text></Pressable>`.
    - Botón anclar: `const st = pinButtonState(did, pinned);` `<Pressable testID={`adv-pin-${did}`} disabled={st==='limit'} onPress={()=>toggle(did)}><Text>{PIN_LABELS[st]}</Text></Pressable>`.
- **Modal ampliar** (`expandedDid !== null`): `<Modal testID="adv-chart-modal" visible transparent onRequestClose={()=>setExpandedDid(null)}>` con `<LineChart points={history[expandedDid]} width={340} height={260} min max />` + `<Pressable testID="adv-chart-close" onPress={()=>setExpandedDid(null)}>`. **Dispose-on-unmount (CA9):** el `useLiveReadings` limpia su intervalo en el cleanup del `useEffect`; el `Modal`/`LineChart` no crea timers/listeners propios (LineChart es SVG puro sin estado) → cerrar el modal (setExpandedDid(null)) desmonta el LineChart ampliado sin dejar nada colgando. Test de lifecycle: montar → abrir modal → desmontar screen → `useLiveReadings` interval `clearInterval` llamado (spy), sin warnings de "state update on unmounted".

### 9.4 Tests (`TelemetryAdvancedScreen.test.tsx`, NUEVO — Tests)
Mockea `@/hooks/usePinnedWidgets` (pinned controlado + toggle spy), `@/hooks/useLiveReadings` (→ `{}` o valores fijos). CA7: filtro `Todos` → 3 filas; press `adv-filter-Climatización` → 3 filas (única categoría) / un filtro inexistente ocultaría no-coincidentes (test sobre `filterByCategory` puro en `sensor_display_catalog.test.ts`). CA8: press `adv-pin-IDE00202` cuando no está anclado → `toggle('IDE00202')` llamado. CA9: abrir `adv-expand-IDE00201` → `getByTestId('adv-chart-modal')` visible; press `adv-chart-close` → modal desaparece; desmontar → interval limpiado.

---

## 10. RF7 — Retema exacto de componentes de viz (hex → token)

`import { colors, fonts } from '@/theme/tokens';` en cada fichero. Mapeo VINCULANTE (Dev aplica exactamente esto; Tests asertan ausencia de los hex viejos):

### `src/components/Gauge.tsx` (MODIFICADO)
| Hex viejo | Ubicación | → Token |
|---|---|---|
| `#333` | `<Circle fill>` (hub, línea 36) | `colors.muted` |
| `#2f6fed` | `<Line stroke>` (aguja, línea 38) | `colors.accent` |
| (sin color) | `styles.value` Text | añadir `color: colors.fg` |

### `src/components/LineChart.tsx` (MODIFICADO)
| Hex viejo | Ubicación | → Token |
|---|---|---|
| `#2f6fed` | `<Polyline stroke>` (línea 44) | `colors.accent` |

### `src/components/BooleanIndicator.tsx` (MODIFICADO)
| Hex viejo | Ubicación | → Token |
|---|---|---|
| `#2e7d32` | badge ON `backgroundColor` (línea 23) | `colors.success` |
| `#9e9e9e` | badge OFF `backgroundColor` (línea 23) | `colors.muted` |
| `#333` | `styles.label color` (línea 40) | `colors.fg` |
| `#fff` | `styles.state color` (línea 48) | `colors.bg` |

Ningún cambio de estructura/testID/props en los 3 componentes — solo colores (y el `color` añadido al value del Gauge). `Gauge.test.tsx`/`BooleanIndicator.test.tsx` existentes NO se tocan salvo que aserten un hex viejo (verificar; si lo hacen, entra en el set de reescritura — comprobar en §13). **RF7 es independiente de RF0-RF6: Dev puede aplicarlo primero.**

### 10.1 Test de retema (`Gauge.test.tsx`/`LineChart.test.tsx`/`BooleanIndicator.test.tsx`, ampliados — Tests)
CA6: por componente, render y aserción de que el árbol NO contiene los hex viejos de su tabla y SÍ el token correspondiente (`toHaveStyle`/props de `stroke`/`fill`). `LineChart` no tiene test hoy → **NUEVO** `LineChart.test.tsx`.

---

## 11. Navegación + AppHeader + HomeScreen (RF6 wiring, RF5 montaje)

### 11.1 `src/navigation/types.ts` (MODIFICADO — Dev)
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined;                 // NUEVO
};
export type TelemetryAdvancedScreenProps = NativeStackScreenProps<RootStackParamList, 'TelemetryAdvanced'>;
```

### 11.2 `src/navigation/RootNavigator.tsx` (MODIFICADO — Dev)
Añadir `import { TelemetryAdvancedScreen } from '@/screens/TelemetryAdvancedScreen';` y `<Stack.Screen name="TelemetryAdvanced" component={TelemetryAdvancedScreen} options={{ title: 'Telemetría avanzada' }} />`.

### 11.3 `src/components/AppHeader.tsx` (MODIFICADO — Dev)
`HEADER_MENU_ITEMS`: `TelemetryAdvanced` pasa de `placeholder: true` → `placeholder: false` (RF6 lo activa). `Settings` sigue `placeholder: true`. Ningún otro cambio.
**Test (`AppHeader.test.tsx` MODIFICADO):** eliminar la aserción de `header-menu-item-TelemetryAdvanced-note` ('Próximamente'); añadir: press `header-menu-item-TelemetryAdvanced` → `onNavigate('TelemetryAdvanced')`. `Settings` sigue mostrando su `-note`.

### 11.4 `src/screens/HomeScreen.tsx` (MODIFICADO — Dev)
- `handleNavigate`: añadir `if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced');` (deja de ser no-op).
- Montar el grid **bajo el hero, sobre las quick actions** (posición 2.1 bis en la composición §5.2 de 0025):
  ```tsx
  const { pinned, toggle } = usePinnedWidgets();
  const readings = useLiveReadings(pinned);
  // ...tras <VehicleInfoCard/>, antes de los HealthCards:
  <TelemetryWidgetGrid pinned={pinned} readings={readings}
    onUnpin={toggle} onAddPress={() => navigation?.navigate('TelemetryAdvanced')} />
  ```
- **Test (`HomeScreen.test.tsx` REESCRITO):** añade `jest.mock('@/hooks/usePinnedWidgets', () => ({ usePinnedWidgets: () => ({ pinned: ['IDE00193','IDE00201','IDE00202'], toggle: jest.fn(), ready: true }) }))` y `jest.mock('@/hooks/useLiveReadings', () => ({ useLiveReadings: () => ({}) }))` (evita SQLite/timers en el árbol de Home). Nueva aserción: `getByTestId('telemetry-widget-grid')` presente con 3 tarjetas. **Conserva** todas las aserciones 0025 (header/pill/health cards/quick actions/alerts/SensorMenu/diagnostic-button/CA6 reconnect).

---

## 12. Cambios de configuración / dependencias

- `packages/mobile/package.json`: añadir a `dependencies` `"zod": "^3.22.4"` (lo usa `odx_formula_schema.ts` portado; alinear versión con backend). `axios` deja de usarse en mobile (device_api/sensor_api borrados) — puede quitarse de `dependencies` si ningún otro import lo usa (verificar con grep; si algo más lo usa, dejarlo). Dev corre `npm install` en la raíz tras editar.
- `packages/mobile/tsconfig.json`: asegurar `"resolveJsonModule": true` y `"esModuleInterop": true` (para `import odxFormulasJson from '...json'`). Si ya están (heredados del base), no tocar.
- `packages/mobile/jest.config.js`: exclusiones de coverage de §4.4.
- **Buffer**: ya polyfilled por 0024 (`buffer` dep + polyfill en entry). `odx_translator`/`sensor_reading` usan `Buffer` global → OK en Jest (Node) y en Hermes (polyfill 0024). No hay cambio nuevo.

---

## 13. Plan fichero-por-fichero (Dev / Tests disjuntos)

### 13.1 Producción (Dev) — Capa A
| Fichero | Acción |
|---|---|
| `src/db/schema.ts` | MODIFICADO (+2 tablas DDL, §1.1) |
| `src/db/database.ts` | NUEVO (execAsync + initConnectionTables, §1.2) |
| `src/services/device_repository.ts` | NUEVO (reemplaza device_api.ts, §2) |
| `src/services/device_api.ts` | **ELIMINADO** |
| `src/services/connection_session.ts` | NUEVO (establishSession, §3.2) |
| `src/store/device_store.ts` | MODIFICADO (+activeSession, §3.1) |
| `src/hooks/useConnection.ts` | MODIFICADO (pila unificada, §3.4) |
| `src/screens/DevicesScreen.tsx` | MODIFICADO (handleSelect, §3.5) |
| `src/infrastructure/did_codec.ts` | MODIFICADO (+IDE00202, §4.1) |
| `src/infrastructure/odx_translator.ts` | NUEVO (copia verbatim) |
| `src/infrastructure/odx_formula_schema.ts` | NUEVO (copia verbatim) |
| `src/infrastructure/odx_formula_strategies.ts` | NUEVO (copia verbatim) |
| `src/infrastructure/odx_formulas.json` | NUEVO (copia verbatim) |
| `src/infrastructure/odx_formula_loader.ts` | NUEVO (adaptado import estático, §4.3) |
| `src/core/exceptions/odx_error.ts` | NUEVO (copia verbatim) |
| `src/core/value_objects/sensor_reading.ts` | NUEVO (copia verbatim) |

### 13.2 Producción (Dev) — Capa B
| Fichero | Acción |
|---|---|
| `src/services/sensor_reader.ts` | NUEVO (§5); `src/services/sensor_api.ts` **ELIMINADO** |
| `src/screens/DashboardScreen.tsx` | MODIFICADO (import readSensor, §5.4) |
| `src/lib/sensor_display_catalog.ts` | NUEVO (§6) |
| `src/services/widget_repository.ts` | NUEVO (§7.1) |
| `src/store/widget_store.ts` | NUEVO (§7.2) |
| `src/hooks/usePinnedWidgets.ts` | NUEVO (§7.3) |
| `src/hooks/useLiveReadings.ts` | NUEVO (§7.4) |
| `src/components/TelemetryWidgetGrid.tsx` | NUEVO (§8) |
| `src/components/TelemetryWidgetCard.tsx` | NUEVO (§8.1) |
| `src/screens/TelemetryAdvancedScreen.tsx` | NUEVO (§9) |
| `src/components/Gauge.tsx` | MODIFICADO (RF7, §10) |
| `src/components/LineChart.tsx` | MODIFICADO (RF7, §10) |
| `src/components/BooleanIndicator.tsx` | MODIFICADO (RF7, §10) |
| `src/navigation/types.ts` | MODIFICADO (§11.1) |
| `src/navigation/RootNavigator.tsx` | MODIFICADO (§11.2) |
| `src/components/AppHeader.tsx` | MODIFICADO (§11.3) |
| `src/screens/HomeScreen.tsx` | MODIFICADO (§11.4) |
| `packages/mobile/package.json` | MODIFICADO (+zod, §12) |
| `packages/mobile/jest.config.js` | MODIFICADO (coverage, §4.4) |
| `packages/mobile/tsconfig.json` | MODIFICADO si falta resolveJsonModule (§12) |

### 13.3 Tests (Tests) — nuevos
| Fichero | Cubre |
|---|---|
| `src/services/device_repository.test.ts` | CA0 (SQL local, cero red — espía axios/fetch no llamados) |
| `src/services/connection_session.test.ts` | establishSession (connect+openSession en orden) |
| `src/services/sensor_reader.test.ts` | CA3 (traducción 3 DIDs vs oráculos odx_formulas) + CA4 (NoActiveSessionError sin sesión) |
| `src/lib/sensor_display_catalog.test.ts` | CA2-adj (getDisplayMeta 3 DIDs), CA7 (filterByCategory puro), pinButtonState, normalizePinned |
| `src/services/widget_repository.test.ts` | CA5-adj (round-trip SQLite pinned) |
| `src/store/widget_store.test.ts` | togglePin respeta MAX_WIDGETS |
| `src/hooks/usePinnedWidgets.test.tsx` | hidratación + write-through (CA5/CA8 base) |
| `src/hooks/useLiveReadings.test.ts` | sin sesión → nulls; limpia intervalo al desmontar |
| `src/components/TelemetryWidgetGrid.test.tsx` | CA5 (max 3), CA6 (vizKind→componente + sin hex viejos) |
| `src/screens/TelemetryAdvancedScreen.test.tsx` | CA7/CA8/CA9 |
| `src/components/LineChart.test.tsx` | RF7 (stroke=accent, sin #2f6fed) |
| `src/infrastructure/odx_formula_loader.test.ts` | carga JSON estático → 3 DIDs (CA2/CA3 base) |
| `src/infrastructure/did_codec.test.ts` | **NUEVO en mobile** (o AMPLIADO si ya existe copia): IDE00202→[0x00,0x02], CA2 |

### 13.4 Tests (Tests) — reescritos/modificados (§0)
`device_api.test.ts` (ELIMINADO), `useConnection.test.ts` (REESCRITO), `DevicesScreen.test.tsx` (REESCRITO), `DashboardScreen.test.tsx` (REESCRITO), `HomeScreen.test.tsx` (REESCRITO), `AppHeader.test.tsx` (MODIFICADO), `Gauge.test.tsx`/`BooleanIndicator.test.tsx` (AMPLIADOS con aserción RF7 si no cubren hex; verificar).

### 13.5 Verificaciones previas que Dev debe hacer (no asumir)
- Confirmar que `src/core/exceptions/parse_error.ts` (copiado por 0024) incluye `InvalidSensorValueError` **y** `InvalidSensorDataError` (los usa `sensor_reading.ts`/`odx_translator.ts`). Si 0024 copió una versión recortada, completar con las clases del backend (verbatim).
- Confirmar que existe `src/core/exceptions/protocol_error.ts` y `did_codec.ts`/`uds_handler.ts` (copiados por 0024) — sí (verificado en repo).
- Grep `axios` en `src/` tras borrar device_api/sensor_api: si queda 0 usos, quitar `axios` de `package.json`; si no, dejarlo.

**Disjunción Dev↔Tests:** Dev escribe SOLO `src/**` de producción + config; Tests escribe SOLO `*.test.ts(x)`. Ningún fichero aparece en ambas columnas. Los ficheros de test reescritos (§13.4) son responsabilidad EXCLUSIVA de Tests; Dev no los toca.

---

## 14. Riesgos + evaluación de alcance

1. **`IDE00202` sin fuente de verdad de bytes** (§4.1) — decisión unilateral `[0x00,0x02]`, verificable solo con hardware (CA12). Mitigación: Tests usa el mismo valor en el mock → CA2/CA3 verdes; corrección de 1 línea si el Vgate discrepa.
2. **Tests reescritos por cambio de pila** (§0) — trampa análoga a 0025 §0.1. Sin reescribir `useConnection`/`DevicesScreen`/`DashboardScreen`/`HomeScreen` tests, no hay verde-a-la-primera.
3. **SQLite en el árbol de Home** — `usePinnedWidgets`/`useLiveReadings` abren `expo-sqlite`/timers; `HomeScreen.test` DEBE mockear ambos hooks (§11.4) o rompe. Documentado.
4. **`activeSession` guarda instancias de clase en Zustand** — es consistente con el store actual (ya guarda objetos `selectedDevice`); la lectura vía `getState()` en `sensor_reader` evita staleness. No se serializa (no hay persist middleware). OK.
5. **CA9 lifecycle** — el diseño evita timers/listeners propios en el modal (LineChart es SVG puro; el único intervalo es `useLiveReadings`, con cleanup). Bajo riesgo.

**Evaluación de alcance (nota honesta al orquestador):** la SPEC se autoclasifica M/L; el diseño confirma que es **L real** — ~35 ficheros tocados (18 producción nuevos/modificados en capa A+B, ~13 tests nuevos, 6 tests reescritos). Es coherente con la fusión deliberada de dos capas, pero está en el límite superior de "una sola orquestación". **Recomendación:** Dev secuencia estrictamente **Capa A (RF0-RF2) → verificar suite → Capa B (RF3-RF7)**, con RF7 (retema, independiente) hecho en cualquier momento. Si durante la implementación la Capa B se desborda, el punto de corte natural (ya previsto en la "Reconciliación de alcance" de la SPEC) es cerrar la Capa A como entrega parcial verde y mover RF3-RF7 a una segunda orquestación — NO cortar por la mitad ninguna de las dos capas. No hay lógica de dominio nueva inventada: todo RF0-RF3 es recableado/puerto de código ya probado (`UDSHandler`, `ODXTranslator`, `createVgateStack`).
```
