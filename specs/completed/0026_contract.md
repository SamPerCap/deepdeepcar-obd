# SPEC 0026 — Architecture Contract (On-device live telemetry + connection unification + pinnable grid, mobile)

Mobile Phase 3. Two merged layers (user decision) with **mandatory internal sequencing**:

- **Layer A — Connection (FR0-FR2)**: local device persistence (SQLite), unified BLE+UDS session (`activeSession`), closure of the on-device DID/ODX chain. **Dev implements and verifies this layer FIRST.**
- **Layer B — Telemetry (FR3-FR7)**: `sensor_reader`, presentation catalog, pinnable grid, advanced view, component retheme. Builds on the already closed layer A.
- **FR7 (retheme) is independent of everything**: it only depends on `theme/tokens.ts` (already stable). Dev can do it in parallel from minute 0.

Tests and Dev work **in parallel on disjoint files** (co-located tests `*.test.ts(x)` vs `src/`) against the exact contracts of this document — green-on-the-first-try. Conventions confirmed against the real code (not assumed):

- **Co-located tests**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. There is NO `tests/unit/`.
- Alias `@/*` → `packages/mobile/src/*` and `@shared/*` → `packages/shared/src/*` in `tsconfig.json`/`babel.config.js`/`jest.config.js`. Copying from the backend keeping the relative layout makes `@/core/...`/`@/infrastructure/...` resolve without touching imports (SPEC 0024 pattern).
- `preset:'jest-expo'`, global `coverageThreshold` 80%. `expo-sqlite` is **NOT** auto-mocked under jest-expo: each test that touches persistence mocks `expo-sqlite` with the pattern of `src/services/storage.test.ts` (§13.3).
- `@deepdeepcar/shared` exports `SensorReadingResponseDTO { did; value; unit; withinRange; range:[number,number] }` — reading contract that does NOT change (consumed by `DashboardScreen`/`useSensorHistory`).
- `createVgateStack()` (SPEC 0024) **already exists** in `src/infrastructure/ble/vgate_stack.ts` and returns `{ connector: Elm327DeviceConnector; handler: UDSHandler }` (type `VgateStack`). `handler.openSession('extended')` + `handler.readDataByIdentifier(did)` already work against the `react-native-ble-plx` mock of `0024_contract.md`.

---

## 0. FR ↔ existing tests collisions — files that are REWRITTEN (Tests' responsibility)

Same as 0025 §0.1: layer A changes the connection stack and the reading source, so **tests that assert the OLD surface are rewritten**. They are not regressions — they are legitimate contract updates. Closed list (Tests does NOT touch any other):

| Test file | Action | Reason |
|---|---|---|
| `src/services/device_api.test.ts` | **DELETED** | `device_api.ts` (HTTP/axios) is deleted; replaced by `device_repository.test.ts` (§13). |
| `src/hooks/useConnection.test.ts` | **REWRITTEN** | The stack goes from `BLEScanner` → `createVgateStack()`. Mocks `@/infrastructure/ble/vgate_stack` + `@/services/device_repository` (§3.4). Preserves the observable mount behavior (auto-reconnect + cancelled guard). |
| `src/screens/DevicesScreen.test.tsx` | **REWRITTEN** | `handleSelect` uses `createVgateStack()` + `openSession` + local `saveDevice` (§3.5). |
| `src/screens/DashboardScreen.test.tsx` | **REWRITTEN** | `sensor_api` → `sensor_reader`: replaces `jest.mock('@/services/sensor_api')` with `jest.mock('@/services/sensor_reader')` (§5.4). Everything else in the test is kept. |
| `src/screens/HomeScreen.test.tsx` | **REWRITTEN** | Home mounts the grid + navigates to TelemetryAdvanced. Adds mocks of `@/hooks/usePinnedWidgets` and `@/hooks/useLiveReadings` (§8.4/§11). Keeps ALL existing 0025 assertions (header, health cards, quick actions, alerts, SensorMenu, diagnostic-button). |
| `src/components/AppHeader.test.tsx` | **MODIFIED** | The `TelemetryAdvanced` item stops being a placeholder (§11.2): the assertion of its `-note 'Próximamente'` is removed; a check is added that pressing it calls `onNavigate('TelemetryAdvanced')`. |

> **Main trap:** Dev does NOT keep the old assertions of these files; Tests rewrites them. Tests does NOT rewrite any other of the 23 test files. `sensor_catalog.test.ts` is NOT touched (§6 creates a SEPARATE display file, it does not modify `sensor_catalog.ts`).

---

# LAYER A — CONNECTION (FR0-FR2)

## 1. Local persistence — exact SQLite schema (FR0/FR5)

**Decision: single engine `expo-sqlite`, reusing the `coche.db` file from SPEC 0007.** `@react-native-async-storage/async-storage` is not introduced. `storage.ts` (readings, SPEC 0007) is **NOT touched** (its test mocks `./storage`). A new access module `src/db/database.ts` is created that opens the SAME `DB_NAME` (`'coche.db'`) with its own `execAsync` choke-point (two `openDatabase('coche.db')` return handles to the same file — harmless). `db/schema.ts` is EXTENDED with the new DDLs (exported constants).

### 1.1 `src/db/schema.ts` (MODIFIED — Dev) — add at the end, without touching the existing content

```ts
/** SPEC 0026: paired devices (FR0). address = natural key; numeric id for stable ordering. */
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

/** SPEC 0026: widgets pinned to the Home grid (FR5). `position` preserves the pin order. */
export const PINNED_WIDGETS_TABLE = 'pinned_widgets';
export const CREATE_PINNED_WIDGETS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PINNED_WIDGETS_TABLE} (
    did TEXT PRIMARY KEY,
    position INTEGER NOT NULL
  );
`;
```

### 1.2 `src/db/database.ts` (NEW — Dev) — shared choke-point

```ts
import * as SQLite from 'expo-sqlite';
import { DB_NAME,
  CREATE_PAIRED_DEVICES_TABLE_SQL, CREATE_PAIRED_DEVICES_INDEX_SQL,
  CREATE_PINNED_WIDGETS_TABLE_SQL } from '@/db/schema';

const db = SQLite.openDatabase(DB_NAME);

/** Same pattern as storage.ts: promise over executeSql (v11), rejects on error (does not swallow). */
export function execAsync(sql: string, params?: (string | number)[]): Promise<SQLite.SQLResultSet>;

/** Idempotent. Creates paired_devices (+index) and pinned_widgets. Call before any read. */
export function initConnectionTables(): Promise<void>;
```

`execAsync` is byte-identical to that of `storage.ts` lines 25-42 (transaction → executeSql → resolve/reject). `initConnectionTables` runs the 3 DDLs of §1.1 in sequence.

---

## 2. `src/services/device_repository.ts` (NEW — Dev, REPLACES `device_api.ts`)

`device_api.ts` (axios) is **DELETED**. Zero network. Exact signature:

```ts
export type PairedDeviceType = 'BLE' | 'Serial' | 'WiFi';

/** Paired device persisted locally (FR0). Replaces DeviceDTO for this flow. */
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

/** Local read ordered by recency (most recent first). initConnectionTables() is called inside. */
export function getSavedDevices(): Promise<PairedDevice[]>;

/** Upsert by address. Bumps last_connected_at to `now`. Returns the persisted record. */
export function saveDevice(input: SaveDeviceInput, now?: number): Promise<PairedDevice>;

/** Bumps last_connected_at of the given address (recency) and returns the record. null if it does not exist. */
export function reconnectDevice(address: string, now?: number): Promise<PairedDevice | null>;
```

**Exact SQL:**
- `getSavedDevices`: `SELECT address, name, type, last_connected_at FROM paired_devices ORDER BY last_connected_at DESC` → map row → `PairedDevice` (`last_connected_at` → `lastConnectedAt`).
- `saveDevice`:
  ```sql
  INSERT INTO paired_devices (address, name, type, last_connected_at)
  VALUES (?, ?, ?, ?)
  ON CONFLICT(address) DO UPDATE SET
    name = excluded.name, type = excluded.type, last_connected_at = excluded.last_connected_at;
  ```
  (`now = now ?? Date.now()`). Then returns `{ ...input, lastConnectedAt: now }`.
- `reconnectDevice`: `UPDATE paired_devices SET last_connected_at = ? WHERE address = ?`; if `rowsAffected === 0` → `return null`; otherwise `SELECT ... WHERE address = ?` and returns the row.

**Compatibility note with `useConnection`:** callers only use `.address` and `.name` of element `[0]` of `getSavedDevices()` → `PairedDevice` covers both. `DeviceDTO`/`CreateDeviceRequestDTO` from `@deepdeepcar/shared` stop being imported in mobile for this flow.

---

## 3. Unified BLE+UDS session (FR1)

### 3.1 `src/store/device_store.ts` (MODIFIED — Dev) — `activeSession` field

Add to `DeviceStoreState` and to `create(...)`, WITHOUT touching the existing content:

```ts
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
// ... inside DeviceStoreState:
  /** Live UDS session (connector+handler) after connecting. null = disconnected / no session. */
  activeSession: VgateStack | null;
  setActiveSession: (session: VgateStack | null) => void;
// ... inside the create initial state:
  activeSession: null,
  setActiveSession: (session) => set({ activeSession: session }),
```

**Consistency between screens:** `activeSession` is the single source of truth. Screens read it by selector (`useDeviceStore(s => s.activeSession)`). `sensor_reader` (§5) reads it with `useDeviceStore.getState().activeSession` **at the time of the call** (it does not capture an old reference) → it always sees the current state. Write always paired with `connectionStatus`:
- connection success → `setActiveSession({connector,handler})` + `setConnectionStatus('connected')`.
- failure/error/disconnection → `setActiveSession(null)` + `setConnectionStatus('disconnected')`.

### 3.2 Shared connection helper — `src/services/connection_session.ts` (NEW — Dev)

To avoid duplicating the connect+openSession sequence between `useConnection` and `DevicesScreen` (SRP/DRY):

```ts
import { createVgateStack, VgateStack } from '@/infrastructure/ble/vgate_stack';

/**
 * Establishes the full stack: createVgateStack → connector.connect(address) →
 * handler.openSession('extended'). Returns the live session. Throws if connect
 * or openSession fail (the caller cleans up activeSession + status).
 * `factory` injectable for tests (default createVgateStack).
 */
export async function establishSession(
  address: string,
  factory: () => VgateStack = createVgateStack
): Promise<VgateStack>;
```

Body (≤20 lines): `const stack = factory(); await stack.connector.connect(address); await stack.handler.openSession('extended'); return stack;`

### 3.3 `src/infrastructure/ble/did_codec.ts` fix — does NOT apply here (see §4). The grid/reading uses `defaultDidMap()` with the 3 DIDs.

### 3.4 `src/hooks/useConnection.ts` (MODIFIED — Dev) — signature preserved, stack changed

The public signature `UseConnectionResult { error; reconnect }` and the mount behavior (auto-reconnect + `cancelled` guard) are preserved EXACTLY. ONLY the interior of `runReconnect` changes: `new BLEScanner().connect(...)` → `establishSession(...)` + set of `activeSession`.

```ts
const runReconnect = useCallback(async (isCancelled: () => boolean): Promise<void> => {
  let savedDevices;
  try { savedDevices = await getSavedDevices(); } catch { return; }   // same as today
  const mostRecent = savedDevices[0];
  if (!mostRecent || isCancelled()) { setConnectionStatus('disconnected'); return; }
  setConnectionStatus('connecting');
  try {
    const session = await establishSession(mostRecent.address);
    if (isCancelled()) { await session.connector.disconnect().catch(() => undefined); return; }
    setActiveSession(session);
    setConnectedDeviceName(mostRecent.name);
    setConnectionStatus('connected');
    void reconnectDevice(mostRecent.address);   // bump recency, fire-and-forget
  } catch (connectError) {
    if (isCancelled()) return;
    setActiveSession(null);
    setConnectionStatus('disconnected');
    setError(connectError instanceof Error ? connectError : new Error(String(connectError)));
  }
}, [setConnectionStatus, setConnectedDeviceName, setActiveSession]);
```

New imports: `establishSession` from `@/services/connection_session`, `getSavedDevices`/`reconnectDevice` from `@/services/device_repository`, `setActiveSession` from the store. The imports of `@/services/ble_scanner` and `@/services/device_api` are REMOVED.

**Rewritten test (`useConnection.test.ts`):**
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
The 6 original cases are re-expressed: "reconnects to most recent" → `expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF')` **and** `expect(mockOpenSession).toHaveBeenCalledWith('extended')`; "sets connecting while in flight" (pending openSession); "sets connected + non-null activeSession after success" (new, AC1); "disconnected if getSavedDevices is empty/rejects"; "error in connect → disconnected + activeSession null". Store reset in `beforeEach` including `activeSession: null`.

### 3.5 `src/screens/DevicesScreen.tsx` (MODIFIED — Dev) — `handleSelect` with unified stack

`handleSelect` replaces `scanner.connect(device.address)` with the UDS stack + local persistence. `scanner` is still used ONLY for `scan()`/`onDeviceFound`/`onError` (scanning does not change). New body of `handleSelect`:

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
  catch { /* best-effort local persist; the connection is already correct */ }
}, [selectDevice, setConnecting, setConnectionStatus, setConnectedDeviceName, setActiveSession]);
```

Imports: `establishSession` from `@/services/connection_session`, `saveDevice` from `@/services/device_repository`. The import of `saveDevice` from `@/services/device_api` is REMOVED. The `styles` block/list JSX does NOT change (note: its colors `#2f6fed`/`#666`/`#eee` are outside FR7 — DevicesScreen is not in the retheme scope of this SPEC; it is documented as debt of a future Phase, same as in 0025 §10).

**Rewritten test (`DevicesScreen.test.tsx`):** mocks `@/infrastructure/ble/vgate_stack` (createVgateStack → {connector:{connect},handler:{openSession}}) + `@/services/device_repository` (saveDevice). Keeps the mock of `@/services/ble_scanner` for `scan()`. `handleSelect` assertion: press row → `mockConnect` + `mockOpenSession('extended')` called, `connectionStatus==='connected'`, `saveDevice` called with `{address,name,type:'BLE'}`.

---

## 4. On-device DID/ODX chain (FR2)

### 4.1 `src/infrastructure/did_codec.ts` (MODIFIED — Dev) — complete `defaultDidMap()`

Add the missing entry. Resulting file:

```ts
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map<string, Buffer>([
    ['IDE00193', Buffer.from([0x00, 0x93])],
    ['IDE00201', Buffer.from([0x00, 0x01])],
    ['IDE00202', Buffer.from([0x00, 0x02])],
  ]);
}
```

> **UNILATERAL DECISION (orchestrator sanity-check):** the 2 bytes of `IDE00202` **have no source of truth** in the repo — the DID→bytes mapping is "source of truth: SPEC mocks, not hexCode arithmetic" (backend `did_codec.test.ts`), and `IDE00202` was never mapped anywhere. I choose `[0x00, 0x02]` for continuity with `IDE00201 → [0x00,0x01]`. It is correct for AC2/AC3 (Tests use the SAME value in the mock echo). The real Vgate value is only confirmed with hardware (AC12, manual) — if when connecting the real device `IDE00202` returns a negative/wrong echo, it is corrected here in 1 line.

### 4.2 ODX chain port — files to copy from `packages/backend/src`

Same pattern as SPEC 0024 (copy to `packages/mobile/src` keeping the layout; the `@/` aliases resolve without touching imports). **`packages/backend/src` is NOT modified.**

| Destination (mobile) | Origin (backend) | Adaptation |
|---|---|---|
| `src/infrastructure/odx_translator.ts` | `infrastructure/odx_translator.ts` | **verbatim** |
| `src/infrastructure/odx_formula_schema.ts` | `infrastructure/odx_formula_schema.ts` | **verbatim** (uses `zod`, already a transitive dep; declare `"zod"` in `package.json`, §12) |
| `src/infrastructure/odx_formula_strategies.ts` | `infrastructure/odx_formula_strategies.ts` | **verbatim** |
| `src/infrastructure/odx_formulas.json` | `infrastructure/odx_formulas.json` | **verbatim** |
| `src/infrastructure/odx_formula_loader.ts` | `infrastructure/odx_formula_loader.ts` | **ADAPTED** (only one): `fs.readFileSync` → static `import` of the JSON |
| `src/core/exceptions/odx_error.ts` | `core/exceptions/odx_error.ts` | **verbatim** (extends `ParseError`, already copied by 0024) |
| `src/core/value_objects/sensor_reading.ts` | `core/value_objects/sensor_reading.ts` | **verbatim** (`SensorValue`, extends `InvalidSensorValueError` from `parse_error.ts` already copied by 0024) |

`parse_error.ts` (`InvalidSensorDataError`, `InvalidSensorValueError`) **is already in `src/core/exceptions/`** (copied by 0024) — reuse, do not re-copy. Verify that 0024's copy includes `InvalidSensorValueError`/`InvalidSensorDataError` (§13.5).

### 4.3 `src/infrastructure/odx_formula_loader.ts` (ADAPTED) — exact form

Replaces the disk read with a static `import` (Metro bundles the JSON). Keeps the Zod validation and the same error `InvalidFormulaConfigError`:

```ts
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import { ODXFormula, odxFormulaFileSchema } from '@/infrastructure/odx_formula_schema';
import odxFormulasJson from '@/infrastructure/odx_formulas.json';

/** Loads the ODX catalog bundled by Metro (no fs). Fails fast to InvalidFormulaConfigError. */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  const result = odxFormulaFileSchema.safeParse(odxFormulasJson);
  if (!result.success) throw new InvalidFormulaConfigError(summarizeZodError(result.error));
  return new Map(Object.entries(result.data));
}

function summarizeZodError(error: ZodError): string { /* identical to the backend */ }
```

`import fs`/`import path`, `DEFAULT_ODX_FORMULAS_PATH`, `readJsonFile`, the `filePath` parameter and `toFormulaMap` (inlined) are REMOVED. Mobile's `tsconfig.json` must allow `resolveJsonModule` (verify; if missing, add it — trivial config change, §12).

### 4.4 Coverage: exclude the verbatim copies in `jest.config.js` (Dev)

Add to `collectCoverageFrom` (same reasons as 0024 §6.1 — already 100% covered in the backend, re-testing them would break the 80% gate):
```js
'!src/infrastructure/odx_translator.ts',
'!src/infrastructure/odx_formula_schema.ts',
'!src/infrastructure/odx_formula_strategies.ts',
```
`odx_formula_loader.ts` (adapted) is **NOT** excluded → its test covers it (§13.5). `did_codec.ts` is ALREADY excluded by 0024. `sensor_reader.ts` (new) is NOT excluded.

---

# LAYER B — TELEMETRY (FR3-FR7)

## 5. `src/services/sensor_reader.ts` (NEW — Dev, REPLACES `sensor_api.ts`)

`sensor_api.ts` (axios) is **DELETED**. It reads from the live `UDSHandler` + translates with the ODX chain. Returns the SAME `SensorReadingResponseDTO` that `sensor_api` consumed (does not break `DashboardScreen`/`useSensorHistory`).

```ts
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useDeviceStore } from '@/store/device_store';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

/** Recognizable error when there is no live UDS session. Consumers map it to "disconnected". */
export class NoActiveSessionError extends Error {
  constructor() {
    super('No hay sesión de conexión activa. Conecta un dispositivo antes de leer sensores.');
    this.name = 'NoActiveSessionError';
    Object.setPrototypeOf(this, NoActiveSessionError.prototype);
  }
}

/** Translator singleton (catalog loaded once). */
const translator = new ODXTranslator(loadOdxFormulas());

/**
 * Reads a DID from the active UDS session and translates it to SensorReadingResponseDTO.
 * @throws NoActiveSessionError if device_store.activeSession is null.
 * Propagates any UDS/ODX error (TimeoutError, UnknownDidError, FormulaNotFoundError…)
 * to the caller, which decides the policy (DashboardScreen → disconnected state).
 */
export async function readSensor(did: string): Promise<SensorReadingResponseDTO> {
  const session = useDeviceStore.getState().activeSession;
  if (!session) throw new NoActiveSessionError();
  const raw = await session.handler.readDataByIdentifier(did);
  const sv = translator.parse(did, raw);
  return { did, value: sv.value, unit: sv.unit, withinRange: sv.isWithinRange(), range: sv.range };
}
```

**Drop-in replacement signature:** `readSensor(did)` has the same shape as `getSensorReading(did)` of `sensor_api`. `DashboardScreen.tsx` changes the import `getSensorReading` from `@/services/sensor_api` → `readSensor` from `@/services/sensor_reader` and renames the call (§5.4). Everything else in `DashboardScreen` intact.

### 5.4 `src/screens/DashboardScreen.tsx` (MODIFIED — Dev)
- Line 4: `import { getSensorReading } from '@/services/sensor_api';` → `import { readSensor } from '@/services/sensor_reader';`
- Line 102: `const r = await getSensorReading(sensor.did);` → `const r = await readSensor(sensor.did);`
- The `catch {}` of `refresh` (line 107) already maps any throw (including `NoActiveSessionError`) to `setConnected(false)` → AC4 without changes. Nothing else changes.
- **Test (`DashboardScreen.test.tsx` rewritten):** `jest.mock('@/services/sensor_api', ...)` → `jest.mock('@/services/sensor_reader', () => ({ readSensor: (...a) => mockReadSensor(...a), NoActiveSessionError: class extends Error {} }))`. The rest of the cases (value, alert, reconnect on failure) identical.

---

## 6. `src/lib/sensor_display_catalog.ts` (NEW — Dev) — presentation metadata (FR4)

**DECISION (explicit delta vs. the literal FR4):** FR4 says "extend `sensor_catalog.ts`". I implement it as a **separate file** `sensor_display_catalog.ts` that imports the domain from `sensor_catalog.ts` — same pattern as the web `sensor_display_catalog.js` and what the NFR "SRP: presentation metadata separated" demands. Additional advantage: `sensor_catalog.ts` and its `sensor_catalog.test.ts` are **NOT touched** (they stay green). Binding shape (ported from the web, identical values):

```ts
import { SENSOR_CATALOG, type SensorCatalogEntry } from '@/lib/sensor_catalog';

export type VizKind = 'line' | 'gauge' | 'boolean';
export interface GaugeThreshold { limit?: number; state: 'ok' | 'warn' | 'danger'; text: string; }
export interface DisplayMeta {
  category: string;
  vizKind: VizKind;
  decimals: number;
  gaugeMax: number | null;               // gauge ceiling; null for line/boolean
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

/** DID → domain + presentation. undefined if the DID is not in both sources. */
export function getDisplayMeta(did: string): ResolvedDisplayMeta | undefined;

/** ['Todos', ...categories present in order of appearance]. OCP: derived from the catalog. */
export const ALL_CATEGORY = 'Todos';
export function listCategories(dids: readonly string[]): string[];

/** Catalog DIDs that pass the filter. ALL_CATEGORY → all. Pure function (AC7). */
export function filterByCategory(dids: readonly string[], category: string): string[];

/** State of the pin button. (ported from telemetry_advanced.js) */
export type PinState = 'pinned' | 'available' | 'limit';
export function pinButtonState(did: string, pinned: readonly string[]): PinState;
export const PIN_LABELS: Record<PinState, string> = {
  pinned: 'Anclado ✓', available: 'Anclar a inicio', limit: 'Límite alcanzado',
};

/** Normalizes a pinned list: filters DIDs without DISPLAY_META, dedups, caps to MAX_WIDGETS. Never empty → DEFAULT_PINNED. */
export function normalizePinned(dids: readonly string[]): string[];
```

`getDisplayMeta(did)`: `const meta = DISPLAY_META[did]; const entry = SENSOR_CATALOG.find(s=>s.did===did); if(!meta||!entry) return undefined; return { ...entry, ...meta };`
`filterByCategory`: `category===ALL_CATEGORY ? [...dids] : dids.filter(d => getDisplayMeta(d)?.category === category)`.
`pinButtonState`: `pinned.includes(did) ? 'pinned' : pinned.length>=MAX_WIDGETS ? 'limit' : 'available'`.
`normalizePinned`: `const valid = [...new Set(dids)].filter(d => DISPLAY_META[d]).slice(0,MAX_WIDGETS); return valid.length ? valid : [...DEFAULT_PINNED];`

---

## 7. Persistence + reactive state of pinned widgets (FR5/FR6/AC5/AC8)

Two layers (SRP): SQLite = persistence; Zustand = cross-screen reactivity (AC8 "without reloading").

### 7.1 `src/services/widget_repository.ts` (NEW — Dev)
```ts
/** Reads the pinned DIDs (ORDER BY position). Empty/error → DEFAULT_PINNED. Never throws. */
export function loadPinnedWidgets(): Promise<string[]>;
/** Persists the list (DELETE + INSERT per position, in a transaction). Never throws. */
export function savePinnedWidgets(dids: string[]): Promise<void>;
```
- `loadPinnedWidgets`: `initConnectionTables()`; `SELECT did FROM pinned_widgets ORDER BY position ASC`; `normalizePinned(rows)`; on any error → `[...DEFAULT_PINNED]` (resilient, `useSensorHistory` pattern).
- `savePinnedWidgets`: `initConnectionTables()`; `DELETE FROM pinned_widgets`; for each `(did, i)` → `INSERT INTO pinned_widgets (did, position) VALUES (?, ?)`; try/catch swallows (log warn, no throw).

### 7.2 `src/store/widget_store.ts` (NEW — Dev) — pure reactive state
```ts
export interface WidgetStoreState {
  pinned: string[];                       // initial = [...DEFAULT_PINNED] (grid renders even without hydrating)
  setPinned: (dids: string[]) => void;
  togglePin: (did: string) => void;       // respects MAX_WIDGETS; unpin always allowed
}
```
`togglePin`: if present → remove; if not and `pinned.length < MAX_WIDGETS` → append; otherwise → no-op. Initial state `pinned: [...DEFAULT_PINNED]`. Does NOT touch SQLite (pure).

### 7.3 `src/hooks/usePinnedWidgets.ts` (NEW — Dev) — store↔SQLite bridge
```ts
export interface UsePinnedWidgets {
  pinned: string[];
  toggle: (did: string) => void;          // updates store AND persists (write-through)
  ready: boolean;
}
export function usePinnedWidgets(): UsePinnedWidgets;
```
- On mount (once, `startedRef`): `loadPinnedWidgets().then(setPinned).finally(()=>setReady(true))`. Hydrates the store from SQLite.
- `toggle(did)`: `togglePin(did)` (store) and after the update `savePinnedWidgets(next)` (fire-and-forget). Returns the store's `pinned` (reactive) → Home and Advanced share state without reloading (AC8); SQLite guarantees survival to remount/restart (AC5).
- Resilient: SQLite failures degrade to memory-only (never throws), `useSensorHistory` pattern.

### 7.4 `src/hooks/useLiveReadings.ts` (NEW — Dev, manual-verify for AC12)
```ts
export interface LiveReadingsState { [did: string]: SensorReadingResponseDTO | null; }
/** Polls readSensor(did) for each DID in `dids` every `intervalMs` (default 1000). Without activeSession → all null (no-data). Clears the interval on unmount. `read` injectable for tests. */
export function useLiveReadings(dids: readonly string[], intervalMs?: number,
  read?: (did: string) => Promise<SensorReadingResponseDTO>): LiveReadingsState;
```
Reuses the `useAutoRefresh` pattern (setInterval + cleanup). Maintains an optional per-DID buffer for `line` (last N values) exposed via a secondary `Record<did, number[]>` if the grid needs it; MVP: the grid/row keeps its own buffer with `pushReading` (`@/lib/sensor_status`). The live update is **manual verification (AC12)**; headless only tests that without a session it returns nulls and that it clears the interval.

---

## 8. `src/components/TelemetryWidgetGrid.tsx` (NEW — Dev) — pinnable grid (FR5)

(Almost) pure presentation: receives `pinned` + `readings`, resolves meta internally, **never renders more than `MAX_WIDGETS` cards** and fills gaps.

```ts
export interface TelemetryWidgetGridProps {
  pinned: string[];
  readings?: Record<string, SensorReadingResponseDTO | null>;   // default {}
  history?: Record<string, number[]>;                            // series for vizKind 'line'; default {}
  onUnpin?: (did: string) => void;
  onAddPress?: () => void;                                       // navigates to TelemetryAdvanced (gaps)
}
export function TelemetryWidgetGrid(props: TelemetryWidgetGridProps): React.JSX.Element;
```

**Structure:**
- `<View testID="telemetry-widget-grid">`.
- `const capped = pinned.slice(0, MAX_WIDGETS);` → for each `did` with valid `meta = getDisplayMeta(did)`, `<TelemetryWidgetCard testID={`telemetry-widget-${did}`} meta reading history onUnpin/>`.
- Gaps: for each index `rendered..MAX_WIDGETS-1` → `<Pressable testID={`telemetry-widget-empty-${i}`} accessibilityRole="button" onPress={onAddPress}>` with label `'Añadir telemetría'`.
- AC5: since `capped` is limited to 3 and DIDs without meta are skipped, **the number of cards ∈ [0,3]** even if `pinned` brings more (defensive test with 5 entries → 3 cards, 0 gaps).

### 8.1 `src/components/TelemetryWidgetCard.tsx` (NEW — Dev) — render by vizKind
```ts
export interface TelemetryWidgetCardProps {
  testID: string;
  meta: ResolvedDisplayMeta;
  reading: SensorReadingResponseDTO | null;
  history?: number[];
  onUnpin?: () => void;
}
```
- `<View testID={testID} style={card}>` (background `colors.surface`, border `colors.border`, `radii.md`, padding `spacing.lg`).
  - Header: `<Text style={{color: colors.fg, fontFamily: fonts.display}}>{meta.name}</Text>` + button `<Pressable testID={`${testID}-unpin`} onPress={onUnpin}><Text>Anclado ✓</Text></Pressable>` (if `onUnpin`).
  - Body by `meta.vizKind`:
    - `'gauge'` → `<Gauge value={reading?.value ?? meta.min ?? 0} min={meta.min ?? 0} max={meta.gaugeMax ?? meta.max ?? 0} unit={meta.unit} />`.
    - `'line'` → `<LineChart points={history ?? []} min={meta.min ?? 0} max={meta.max ?? 25} />` + value chip `reading?.value ?? '—'`.
    - `'boolean'` → `<BooleanIndicator value={reading?.value ?? 0} label={meta.name} />`.
  - No-data state: when `reading == null`, gauge/line show their already existing fallback (`--`/empty svg); boolean → OFF. No crash (AC4).

**All the viz components consumed here are rethemed (FR7, §10)** → no color from the old palette (AC6).

### 8.4 Grid tests (`TelemetryWidgetGrid.test.tsx`, NEW — Tests)
- Defensive AC5: `pinned=['IDE00193','IDE00201','IDE00202','IDE00193','X']` → `queryAllByTestId(/^telemetry-widget-(?!empty)/)` length `=== 3`; 0 gaps.
- With `pinned=['IDE00193']` → 1 card + 2 gaps (`telemetry-widget-empty-1`, `-empty-2`); press gap → `onAddPress` called.
- AC6: `getByTestId('telemetry-widget-IDE00193')` contains `gauge`; `-IDE00201` contains `line-chart`; `-IDE00202` contains `boolean-indicator`. Style assertion: none with `#2f6fed`/`#333`/`#2e7d32`/`#9e9e9e`/`#fff` (AC1 pattern of 0025).

---

## 9. `src/screens/TelemetryAdvancedScreen.tsx` (NEW — Dev) — advanced view (FR6)

Full list of the catalog + filter chips + pin/unpin per row (same state as Home via `usePinnedWidgets`) + enlarged chart modal for `line`.

```ts
export function TelemetryAdvancedScreen(
  props?: Partial<TelemetryAdvancedScreenProps>
): React.JSX.Element;
```
(optional navigation → mountable in tests without a navigator, HomeScreen/DashboardScreen pattern).

**Local state:** `activeCat: string` (`useState(ALL_CATEGORY)`); `expandedDid: string | null` (modal). `pinned`/`toggle` from `usePinnedWidgets()`. `readings` from `useLiveReadings(SENSOR_CATALOG.map(s=>s.did))`.

**Structure:**
- `<View testID="telemetry-advanced-screen" style={{flex:1, backgroundColor: colors.bg}}>` + optional `<AppHeader .../>` (or own header — the stack header already gives title/back; use a simple header).
- **Filter chips** `<View testID="adv-filters">`: for each `cat` of `listCategories(dids)` → `<Pressable testID={`adv-filter-${cat}`} onPress={()=>setActiveCat(cat)} style={cat===activeCat ? chipActive : chip}><Text>{cat}</Text></Pressable>`.
- **List** `<ScrollView testID="adv-sensor-list">`: `filterByCategory(dids, activeCat)` → for each `did` with `meta`:
  - `<View testID={`adv-row-${did}`}>`:
    - Info: `<Text testID={`adv-row-${did}-category`}>{meta.category}</Text>` + `<Text>{meta.name}</Text>`.
    - Viz (reuses `TelemetryWidgetCard` body or inline): gauge/line/boolean with `readings[did]`. For `line`, button `<Pressable testID={`adv-expand-${did}`} onPress={()=>setExpandedDid(did)}><Text>Ampliar</Text></Pressable>`.
    - Pin button: `const st = pinButtonState(did, pinned);` `<Pressable testID={`adv-pin-${did}`} disabled={st==='limit'} onPress={()=>toggle(did)}><Text>{PIN_LABELS[st]}</Text></Pressable>`.
- **Enlarge modal** (`expandedDid !== null`): `<Modal testID="adv-chart-modal" visible transparent onRequestClose={()=>setExpandedDid(null)}>` with `<LineChart points={history[expandedDid]} width={340} height={260} min max />` + `<Pressable testID="adv-chart-close" onPress={()=>setExpandedDid(null)}>`. **Dispose-on-unmount (AC9):** `useLiveReadings` clears its interval in the `useEffect` cleanup; the `Modal`/`LineChart` creates no timers/listeners of its own (LineChart is stateless pure SVG) → closing the modal (setExpandedDid(null)) unmounts the enlarged LineChart leaving nothing dangling. Lifecycle test: mount → open modal → unmount screen → `useLiveReadings` interval `clearInterval` called (spy), no "state update on unmounted" warnings.

### 9.4 Tests (`TelemetryAdvancedScreen.test.tsx`, NEW — Tests)
Mocks `@/hooks/usePinnedWidgets` (controlled pinned + toggle spy), `@/hooks/useLiveReadings` (→ `{}` or fixed values). AC7: filter `Todos` → 3 rows; press `adv-filter-Climatización` → 3 rows (single category) / a non-existent filter would hide non-matching ones (test on the pure `filterByCategory` in `sensor_display_catalog.test.ts`). AC8: press `adv-pin-IDE00202` when not pinned → `toggle('IDE00202')` called. AC9: open `adv-expand-IDE00201` → `getByTestId('adv-chart-modal')` visible; press `adv-chart-close` → modal disappears; unmount → interval cleared.

---

## 10. FR7 — Exact retheme of viz components (hex → token)

`import { colors, fonts } from '@/theme/tokens';` in each file. BINDING mapping (Dev applies exactly this; Tests assert the absence of the old hex values):

### `src/components/Gauge.tsx` (MODIFIED)
| Old hex | Location | → Token |
|---|---|---|
| `#333` | `<Circle fill>` (hub, line 36) | `colors.muted` |
| `#2f6fed` | `<Line stroke>` (needle, line 38) | `colors.accent` |
| (no color) | `styles.value` Text | add `color: colors.fg` |

### `src/components/LineChart.tsx` (MODIFIED)
| Old hex | Location | → Token |
|---|---|---|
| `#2f6fed` | `<Polyline stroke>` (line 44) | `colors.accent` |

### `src/components/BooleanIndicator.tsx` (MODIFIED)
| Old hex | Location | → Token |
|---|---|---|
| `#2e7d32` | ON badge `backgroundColor` (line 23) | `colors.success` |
| `#9e9e9e` | OFF badge `backgroundColor` (line 23) | `colors.muted` |
| `#333` | `styles.label color` (line 40) | `colors.fg` |
| `#fff` | `styles.state color` (line 48) | `colors.bg` |

No structure/testID/props change in the 3 components — only colors (and the added `color` on the Gauge's value). The existing `Gauge.test.tsx`/`BooleanIndicator.test.tsx` are NOT touched unless they assert an old hex (verify; if they do, they enter the rewrite set — check in §13). **FR7 is independent of FR0-FR6: Dev can apply it first.**

### 10.1 Retheme test (`Gauge.test.tsx`/`LineChart.test.tsx`/`BooleanIndicator.test.tsx`, extended — Tests)
AC6: per component, render and assert that the tree does NOT contain the old hex values from its table and DOES contain the corresponding token (`toHaveStyle`/`stroke`/`fill` props). `LineChart` has no test today → **NEW** `LineChart.test.tsx`.

---

## 11. Navigation + AppHeader + HomeScreen (FR6 wiring, FR5 mounting)

### 11.1 `src/navigation/types.ts` (MODIFIED — Dev)
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined;                 // NEW
};
export type TelemetryAdvancedScreenProps = NativeStackScreenProps<RootStackParamList, 'TelemetryAdvanced'>;
```

### 11.2 `src/navigation/RootNavigator.tsx` (MODIFIED — Dev)
Add `import { TelemetryAdvancedScreen } from '@/screens/TelemetryAdvancedScreen';` and `<Stack.Screen name="TelemetryAdvanced" component={TelemetryAdvancedScreen} options={{ title: 'Telemetría avanzada' }} />`.

### 11.3 `src/components/AppHeader.tsx` (MODIFIED — Dev)
`HEADER_MENU_ITEMS`: `TelemetryAdvanced` goes from `placeholder: true` → `placeholder: false` (FR6 activates it). `Settings` stays `placeholder: true`. No other change.
**Test (`AppHeader.test.tsx` MODIFIED):** remove the assertion of `header-menu-item-TelemetryAdvanced-note` ('Próximamente'); add: press `header-menu-item-TelemetryAdvanced` → `onNavigate('TelemetryAdvanced')`. `Settings` still shows its `-note`.

### 11.4 `src/screens/HomeScreen.tsx` (MODIFIED — Dev)
- `handleNavigate`: add `if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced');` (stops being a no-op).
- Mount the grid **below the hero, above the quick actions** (position 2.1 bis in the composition §5.2 of 0025):
  ```tsx
  const { pinned, toggle } = usePinnedWidgets();
  const readings = useLiveReadings(pinned);
  // ...after <VehicleInfoCard/>, before the HealthCards:
  <TelemetryWidgetGrid pinned={pinned} readings={readings}
    onUnpin={toggle} onAddPress={() => navigation?.navigate('TelemetryAdvanced')} />
  ```
- **Test (`HomeScreen.test.tsx` REWRITTEN):** adds `jest.mock('@/hooks/usePinnedWidgets', () => ({ usePinnedWidgets: () => ({ pinned: ['IDE00193','IDE00201','IDE00202'], toggle: jest.fn(), ready: true }) }))` and `jest.mock('@/hooks/useLiveReadings', () => ({ useLiveReadings: () => ({}) }))` (avoids SQLite/timers in the Home tree). New assertion: `getByTestId('telemetry-widget-grid')` present with 3 cards. **Keeps** all 0025 assertions (header/pill/health cards/quick actions/alerts/SensorMenu/diagnostic-button/AC6 reconnect).

---

## 12. Configuration / dependency changes

- `packages/mobile/package.json`: add to `dependencies` `"zod": "^3.22.4"` (used by the ported `odx_formula_schema.ts`; align version with backend). `axios` stops being used in mobile (device_api/sensor_api deleted) — it can be removed from `dependencies` if no other import uses it (verify with grep; if something else uses it, leave it). Dev runs `npm install` at the root after editing.
- `packages/mobile/tsconfig.json`: ensure `"resolveJsonModule": true` and `"esModuleInterop": true` (for `import odxFormulasJson from '...json'`). If already there (inherited from the base), do not touch.
- `packages/mobile/jest.config.js`: coverage exclusions of §4.4.
- **Buffer**: already polyfilled by 0024 (`buffer` dep + polyfill in entry). `odx_translator`/`sensor_reading` use the global `Buffer` → OK in Jest (Node) and in Hermes (polyfill 0024). No new change.

---

## 13. File-by-file plan (Dev / Tests disjoint)

### 13.1 Production (Dev) — Layer A
| File | Action |
|---|---|
| `src/db/schema.ts` | MODIFIED (+2 DDL tables, §1.1) |
| `src/db/database.ts` | NEW (execAsync + initConnectionTables, §1.2) |
| `src/services/device_repository.ts` | NEW (replaces device_api.ts, §2) |
| `src/services/device_api.ts` | **DELETED** |
| `src/services/connection_session.ts` | NEW (establishSession, §3.2) |
| `src/store/device_store.ts` | MODIFIED (+activeSession, §3.1) |
| `src/hooks/useConnection.ts` | MODIFIED (unified stack, §3.4) |
| `src/screens/DevicesScreen.tsx` | MODIFIED (handleSelect, §3.5) |
| `src/infrastructure/did_codec.ts` | MODIFIED (+IDE00202, §4.1) |
| `src/infrastructure/odx_translator.ts` | NEW (verbatim copy) |
| `src/infrastructure/odx_formula_schema.ts` | NEW (verbatim copy) |
| `src/infrastructure/odx_formula_strategies.ts` | NEW (verbatim copy) |
| `src/infrastructure/odx_formulas.json` | NEW (verbatim copy) |
| `src/infrastructure/odx_formula_loader.ts` | NEW (adapted static import, §4.3) |
| `src/core/exceptions/odx_error.ts` | NEW (verbatim copy) |
| `src/core/value_objects/sensor_reading.ts` | NEW (verbatim copy) |

### 13.2 Production (Dev) — Layer B
| File | Action |
|---|---|
| `src/services/sensor_reader.ts` | NEW (§5); `src/services/sensor_api.ts` **DELETED** |
| `src/screens/DashboardScreen.tsx` | MODIFIED (import readSensor, §5.4) |
| `src/lib/sensor_display_catalog.ts` | NEW (§6) |
| `src/services/widget_repository.ts` | NEW (§7.1) |
| `src/store/widget_store.ts` | NEW (§7.2) |
| `src/hooks/usePinnedWidgets.ts` | NEW (§7.3) |
| `src/hooks/useLiveReadings.ts` | NEW (§7.4) |
| `src/components/TelemetryWidgetGrid.tsx` | NEW (§8) |
| `src/components/TelemetryWidgetCard.tsx` | NEW (§8.1) |
| `src/screens/TelemetryAdvancedScreen.tsx` | NEW (§9) |
| `src/components/Gauge.tsx` | MODIFIED (FR7, §10) |
| `src/components/LineChart.tsx` | MODIFIED (FR7, §10) |
| `src/components/BooleanIndicator.tsx` | MODIFIED (FR7, §10) |
| `src/navigation/types.ts` | MODIFIED (§11.1) |
| `src/navigation/RootNavigator.tsx` | MODIFIED (§11.2) |
| `src/components/AppHeader.tsx` | MODIFIED (§11.3) |
| `src/screens/HomeScreen.tsx` | MODIFIED (§11.4) |
| `packages/mobile/package.json` | MODIFIED (+zod, §12) |
| `packages/mobile/jest.config.js` | MODIFIED (coverage, §4.4) |
| `packages/mobile/tsconfig.json` | MODIFIED if resolveJsonModule is missing (§12) |

### 13.3 Tests (Tests) — new
| File | Covers |
|---|---|
| `src/services/device_repository.test.ts` | AC0 (local SQL, zero network — spies that axios/fetch are not called) |
| `src/services/connection_session.test.ts` | establishSession (connect+openSession in order) |
| `src/services/sensor_reader.test.ts` | AC3 (translation of 3 DIDs vs odx_formulas oracles) + AC4 (NoActiveSessionError without session) |
| `src/lib/sensor_display_catalog.test.ts` | AC2-adj (getDisplayMeta 3 DIDs), AC7 (pure filterByCategory), pinButtonState, normalizePinned |
| `src/services/widget_repository.test.ts` | AC5-adj (pinned SQLite round-trip) |
| `src/store/widget_store.test.ts` | togglePin respects MAX_WIDGETS |
| `src/hooks/usePinnedWidgets.test.tsx` | hydration + write-through (AC5/AC8 base) |
| `src/hooks/useLiveReadings.test.ts` | without session → nulls; clears interval on unmount |
| `src/components/TelemetryWidgetGrid.test.tsx` | AC5 (max 3), AC6 (vizKind→component + no old hex) |
| `src/screens/TelemetryAdvancedScreen.test.tsx` | AC7/AC8/AC9 |
| `src/components/LineChart.test.tsx` | FR7 (stroke=accent, no #2f6fed) |
| `src/infrastructure/odx_formula_loader.test.ts` | static JSON load → 3 DIDs (AC2/AC3 base) |
| `src/infrastructure/did_codec.test.ts` | **NEW in mobile** (or EXTENDED if a copy already exists): IDE00202→[0x00,0x02], AC2 |

### 13.4 Tests (Tests) — rewritten/modified (§0)
`device_api.test.ts` (DELETED), `useConnection.test.ts` (REWRITTEN), `DevicesScreen.test.tsx` (REWRITTEN), `DashboardScreen.test.tsx` (REWRITTEN), `HomeScreen.test.tsx` (REWRITTEN), `AppHeader.test.tsx` (MODIFIED), `Gauge.test.tsx`/`BooleanIndicator.test.tsx` (EXTENDED with FR7 assertion if they do not cover hex; verify).

### 13.5 Prior verifications that Dev must do (do not assume)
- Confirm that `src/core/exceptions/parse_error.ts` (copied by 0024) includes `InvalidSensorValueError` **and** `InvalidSensorDataError` (used by `sensor_reading.ts`/`odx_translator.ts`). If 0024 copied a trimmed version, complete it with the backend's classes (verbatim).
- Confirm that `src/core/exceptions/protocol_error.ts` and `did_codec.ts`/`uds_handler.ts` (copied by 0024) exist — yes (verified in repo).
- Grep `axios` in `src/` after deleting device_api/sensor_api: if 0 uses remain, remove `axios` from `package.json`; otherwise, leave it.

**Dev↔Tests disjunction:** Dev writes ONLY production `src/**` + config; Tests writes ONLY `*.test.ts(x)`. No file appears in both columns. The rewritten test files (§13.4) are the EXCLUSIVE responsibility of Tests; Dev does not touch them.

---

## 14. Risks + scope assessment

1. **`IDE00202` with no byte source of truth** (§4.1) — unilateral decision `[0x00,0x02]`, verifiable only with hardware (AC12). Mitigation: Tests uses the same value in the mock → AC2/AC3 green; 1-line correction if the Vgate disagrees.
2. **Tests rewritten due to the stack change** (§0) — trap analogous to 0025 §0.1. Without rewriting the `useConnection`/`DevicesScreen`/`DashboardScreen`/`HomeScreen` tests, there is no green-on-the-first-try.
3. **SQLite in the Home tree** — `usePinnedWidgets`/`useLiveReadings` open `expo-sqlite`/timers; `HomeScreen.test` MUST mock both hooks (§11.4) or it breaks. Documented.
4. **`activeSession` stores class instances in Zustand** — consistent with the current store (it already stores `selectedDevice` objects); reading via `getState()` in `sensor_reader` avoids staleness. It is not serialized (no persist middleware). OK.
5. **AC9 lifecycle** — the design avoids own timers/listeners in the modal (LineChart is pure SVG; the only interval is `useLiveReadings`, with cleanup). Low risk.

**Scope assessment (honest note to the orchestrator):** the SPEC classifies itself as M/L; the design confirms it is **a real L** — ~35 files touched (18 new/modified production in layer A+B, ~13 new tests, 6 rewritten tests). It is consistent with the deliberate merge of two layers, but it is at the upper limit of "a single orchestration". **Recommendation:** Dev sequences strictly **Layer A (FR0-FR2) → verify suite → Layer B (FR3-FR7)**, with FR7 (retheme, independent) done at any time. If during implementation Layer B overflows, the natural cut point (already foreseen in the SPEC's "Scope reconciliation") is to close Layer A as a green partial delivery and move FR3-FR7 to a second orchestration — do NOT cut either layer in half. There is no new invented domain logic: all of FR0-FR3 is rewiring/port of already tested code (`UDSHandler`, `ODXTranslator`, `createVgateStack`).
```
