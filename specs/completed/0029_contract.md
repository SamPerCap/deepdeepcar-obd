# SPEC 0029 — Contrato de Arquitectura (Logging estructurado on-device + visor/exportador de registros)

Feature transversal. Un logger fire-and-forget con persistencia SQLite, instrumentación de los subsistemas de conexión/escaneo, y una pantalla "Registros" con filtro por nivel y compartir vía `Share` núcleo.

Tests y Dev trabajan **en paralelo sobre ficheros disjuntos** (`*.test.ts(x)` co-localizados vs. `src/`) contra los contratos exactos de este documento — verde-a-la-primera. Convenciones confirmadas contra el código real (no supuestas):

- **Tests co-localizados**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. Alias `@/*` → `packages/mobile/src/*`.
- `preset:'jest-expo'`, `coverageThreshold` global 80%. `expo-sqlite` **NO** se auto-mockea (no hay `jest.setup`): cada test de persistencia mockea `expo-sqlite` con el patrón EXACTO de `src/services/widget_repository.test.ts` (DDL auto-success + cola de resultados + `mockFailNext`).
- `SQLite.SQLResultSet.rows._array` es la forma de fila. `rowsAffected` disponible.
- Baseline verificado: **310 tests** pasan hoy (no 279 como dice el texto viejo de la SPEC).

---

## 0. HALLAZGO CRÍTICO DE SEGURIDAD DEL LOGGER (el punto de riesgo de esta SPEC) — verificado empíricamente

Se probó `expo-sqlite` sin mock bajo `jest-expo` (probe descartado tras medir):

1. `SQLite.openDatabase('coche.db')` **NO lanza** al cargar el módulo — devuelve un `WebSQLDatabase` real (`exec`/`execAsync`/`_db`…). Importar `@/db/database` en un test sin mock es seguro **a nivel de import**.
2. **PERO** `execAsync(...)` sin mock **nunca resuelve ni rechaza**: el driver nativo ausente lanza `TypeError: Cannot read properties of undefined (reading 'map')` de forma **asíncrona dentro de la cola de transacciones de expo**, fuera de nuestro `Promise` (los callbacks `resolve`/`reject` no se llaman). Ese error escapa como excepción no-capturable.
3. **Contaminación cruzada demostrada:** un módulo que llama a un logger fire-and-forget (`void insertLog(e).catch(()=>{})`) que alcanza el `execAsync` real **rompe un test POSTERIOR del mismo fichero** — el `TypeError` asíncrono aflora y jest lo atribuye al test que esté corriendo en ese instante. Un `try/catch` + `.catch()` **no** lo contiene (el throw no pasa por nuestra promesa).

**Consecuencia de diseño (vinculante):** el logger **no puede alcanzar el `execAsync` real en los tests existentes sin mock**. Por tanto:
- Todo test que **ejercite un módulo instrumentado sin mockear `expo-sqlite`** DEBE mockear `@/lib/logger` (lista exacta en §9). Es el patrón ya usado en el repo para deps transversales (HomeScreen mockea `useConnection`/`useLiveReadings`).
- Los tests que ya mockean `expo-sqlite` (widget/device/discovery/database/storage) son seguros: el `execAsync` del logger usaría ese mock (que llama limpiamente a `success`/`error`, sin el `TypeError`).
- **`db/database.ts` NO importa el logger** (evita ciclo `database→logger→log_repository→database`): solo recibe la DDL de `app_logs`.

---

## 1. `src/lib/logger.ts` (NUEVO — Dev, CUBIERTO) — API pública fire-and-forget (RF1)

```ts
import { insertLog, type LogEntry, type LogLevel } from '@/services/log_repository';

export type { LogEntry, LogLevel };            // re-export para consumidores

declare const __DEV__: boolean;

/** Núcleo compartido: construye la entrada, la espeja a consola si __DEV__, y dispara
 *  la persistencia SIN esperar ni propagar. NUNCA lanza (todo capturado). ≤20 líneas. */
function emit(level: LogLevel, tag: string, message: string, meta?: Record<string, unknown>): void {
  const entry: LogEntry = { level, tag, message, meta, timestamp: Date.now() };
  try {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      // eslint-disable-next-line no-console
      console[level === 'debug' ? 'log' : level](`[${tag}] ${message}`, meta ?? '');
    }
    void insertLog(entry).catch(() => undefined);   // fire-and-forget; jamás re-lanza
  } catch {
    /* el logger nunca puede ser la causa de un crash (NFR) */
  }
}

export function logDebug(tag: string, message: string, meta?: Record<string, unknown>): void { emit('debug', tag, message, meta); }
export function logInfo (tag: string, message: string, meta?: Record<string, unknown>): void { emit('info',  tag, message, meta); }
export function logWarn (tag: string, message: string, meta?: Record<string, unknown>): void { emit('warn',  tag, message, meta); }
export function logError(tag: string, message: string, meta?: Record<string, unknown>): void { emit('error', tag, message, meta); }
```

**Notas de contrato:**
- Firma pública de las 4 funciones: `(tag: string, message: string, meta?: Record<string, unknown>): void`. **Devuelven `void`, síncronas, jamás lanzan.** La persistencia se dispara sin await (fire-and-forget), igual que `useSensorHistory.persist()`.
- `console[...]` mapea `debug→log`, `info→info`, `warn→warn`, `error→error` (evita `console.debug` que jest silencia). Solo si `__DEV__`.
- `LogLevel`/`LogEntry` se DEFINEN en `log_repository.ts` (§2) y se re-exportan aquí; la dirección de import runtime es única `logger → log_repository` (sin ciclo).

### 1.1 `logger.test.ts` (NUEVO — Tests) → CA1 (boundary) + CA2
`jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn() }))`. `beforeEach`: `jest.clearAllMocks()`.
- **CA1 (boundary):** `logInfo('ble_scanner', 'scan started')` → `insertLog` llamado 1 vez con `expect.objectContaining({ level:'info', tag:'ble_scanner', message:'scan started', meta: undefined, timestamp: expect.any(Number) })`. Repetir para `logDebug`/`logWarn`/`logError` (nivel correcto) y una con `meta` (`{ address:'AA' }` → se pasa tal cual, sin serializar aquí).
- **CA2:** `(insertLog as jest.Mock).mockRejectedValue(new Error('sql fail'))` → `expect(() => logError('t','m')).not.toThrow()`; y no debe quedar rechazo sin capturar (`await new Promise(r => setTimeout(r, 0))` y el test pasa limpio — el `.catch()` lo traga).
- Opcional (`__DEV__` mirror): no imprescindible para CA; si se cubre, spiar `console`.

---

## 2. `src/services/log_repository.ts` (NUEVO — Dev, CUBIERTO) — persistencia SQLite (RF3)

Mismo patrón `execAsync`/`initConnectionTables`/`rows._array` que `widget_repository.ts`. **Reutiliza `initConnectionTables()`** (que en §4 pasa a crear también `app_logs`) — no introduce segundo motor de persistencia.

```ts
import { execAsync, initConnectionTables } from '@/db/database';
import { APP_LOGS_TABLE } from '@/db/schema';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Forma de escritura (logger → repo). meta se serializa a JSON string nullable. */
export interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  meta?: Record<string, unknown>;
  timestamp: number;                 // epoch ms (lo pone el logger con Date.now())
}

/** Forma de lectura (repo → pantalla): LogEntry + id de fila para la key de React. */
export interface StoredLogEntry extends LogEntry { id: number; }

/** Retención (RF2): 3 días de antigüedad Y tope duro de 5000 filas (lo que se alcance primero). */
export const LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;   // 259_200_000
export const LOG_MAX_ROWS = 5000;

interface LogRow {
  id: number; level: string; tag: string; message: string; meta: string | null; timestamp: number;
}

/** Inserta una entrada. PROPAGA en fallo SQL (el logger la traga con .catch — SRP: el repo no decide política). */
export async function insertLog(entry: LogEntry): Promise<void>;

/** Últimos `limit` registros (timestamp DESC, id DESC). Filtro opcional por nivel.
 *  Resiliente: [] ante cualquier fallo SQL (patrón loadPinnedWidgets). */
export async function getRecentLogs(limit: number, levelFilter?: LogLevel): Promise<StoredLogEntry[]>;

/** Purga por antigüedad y por tope de filas. `now` inyectable para tests deterministas.
 *  Resiliente: nunca lanza (traga fallo SQL — la purga es housekeeping, no crítica). */
export async function purgeOld(now?: number): Promise<void>;
```

**SQL EXACTO (oráculos vinculantes para Tests):**

- `insertLog(entry)`:
  1. `await initConnectionTables();`
  2. ```sql
     INSERT INTO app_logs (level, tag, message, meta, timestamp) VALUES (?, ?, ?, ?, ?)
     ```
     params: `[entry.level, entry.tag, entry.message, entry.meta ? JSON.stringify(entry.meta) : null, entry.timestamp]`.
  3. Fallo SQL → **propaga** (no try/catch aquí).

- `getRecentLogs(limit, levelFilter?)`:
  1. `try { await initConnectionTables();`
  2. Sin filtro:
     ```sql
     SELECT id, level, tag, message, meta, timestamp FROM app_logs ORDER BY timestamp DESC, id DESC LIMIT ?
     ```
     params `[limit]`.
     Con filtro:
     ```sql
     SELECT id, level, tag, message, meta, timestamp FROM app_logs WHERE level = ? ORDER BY timestamp DESC, id DESC LIMIT ?
     ```
     params `[levelFilter, limit]`.
  3. Map cada `row: LogRow` → `StoredLogEntry` con `rowToEntry` (abajo).
  4. `} catch { return []; }` (resiliente).

- `purgeOld(now = Date.now())`:
  1. `try { await initConnectionTables();`
  2. Purga por antigüedad:
     ```sql
     DELETE FROM app_logs WHERE timestamp < ?
     ```
     params `[now - LOG_RETENTION_MS]`.
  3. Purga por tope de filas (conserva las 5000 más recientes por id):
     ```sql
     DELETE FROM app_logs WHERE id NOT IN (SELECT id FROM app_logs ORDER BY id DESC LIMIT ?)
     ```
     params `[LOG_MAX_ROWS]`.
  4. `} catch { /* housekeeping, nunca lanza */ }`.

- `rowToEntry(row: LogRow): StoredLogEntry` — **JSON.parse defensivo de `meta`** (string→objeto; `null`→`undefined`; parse inválido→`undefined`):
  ```ts
  function rowToEntry(row: LogRow): StoredLogEntry {
    let meta: Record<string, unknown> | undefined;
    if (row.meta) { try { meta = JSON.parse(row.meta) as Record<string, unknown>; } catch { meta = undefined; } }
    return { id: row.id, level: row.level as LogLevel, tag: row.tag, message: row.message, meta, timestamp: row.timestamp };
  }
  ```

### 2.1 `log_repository.test.ts` (NUEVO — Tests) → CA1 (persistencia) + CA3
Mock `expo-sqlite` con el patrón de `widget_repository.test.ts` (DDL auto-success + `mockResultQueue`/`mockFailNext`). Casos:
- **CA1 insert:** `insertLog({ level:'error', tag:'ble_scanner', message:'connect failed', meta:{ address:'AA', error:'x' }, timestamp: 1699999999999 })` → hay un `INSERT INTO app_logs` cuyos params son `['error','ble_scanner','connect failed','{"address":"AA","error":"x"}',1699999999999]`.
- **CA1 insert meta null:** `meta` ausente → 5º param `null`.
- **getRecentLogs sin filtro:** `queueResult({ rows: { _array: [{ id:2, level:'warn', tag:'t', message:'m', meta:null, timestamp:200 }, { id:1, level:'info', tag:'t', message:'m2', meta:'{"a":1}', timestamp:100 }], length:2 } })` → devuelve 2 `StoredLogEntry`; `[0].id===2`, `[0].meta===undefined`, `[1].meta` es `{ a:1 }`. El SELECT contiene `ORDER BY timestamp DESC` y `LIMIT ?` con param `[limit]`.
- **getRecentLogs con filtro:** `getRecentLogs(50, 'error')` → SELECT contiene `WHERE level = ?`, params `['error', 50]`.
- **getRecentLogs resiliente:** `mockFailNext = true` → `resolves.toEqual([])`.
- **CA3 purgeOld (oráculo exacto):** `purgeOld(1_000_000_000_000)` → exactamente 2 `DELETE FROM app_logs`:
  - 1º: `WHERE timestamp < ?` con param `[999_740_800_000]`  *(1_000_000_000_000 − 259_200_000 — ver worked example §11)*.
  - 2º: contiene `id NOT IN (SELECT id FROM app_logs ORDER BY id DESC LIMIT ?)` con param `[5000]`.
- **purgeOld resiliente:** `mockFailNext = true` → `resolves.toBeUndefined()` (no lanza).

---

## 3. Instrumentación de subsistemas (RF4) — puntos EXACTOS

> **Reconciliación de alcance CA4/RF4 (decisión de arquitecto, vinculante):** los caminos de **polling de alta frecuencia NO se instrumentan** — `sensor_reader.ts` (llamado ~1×/s por DID) y `useLiveReadings.ts` (tick ~1×/s) producirían un **flood** que, con la purga de 5000 filas, **desalojaría en minutos las entradas WARN/ERROR** que la feature existe para conservar — viola la NFR "el logger nunca puede ser causa de problemas" y el propósito mismo del visor. `device_repository.ts` tampoco se instrumenta: es una capa de datos que **propaga** (no traga), y sus fallos ya se registran un nivel arriba en `useConnection` (`getSavedDevices` catch). CA4 (éxito+fallo) queda **plenamente satisfecha por los 3 subsistemas de evento discreto**: `connection_session`, `useConnection`, `ble_scanner`. Docs marcará CA4 con esta nota; Tests asierta CA4 sobre esos 3 módulos (NO sobre sensor_reader). Es una reconciliación de RF/CA análoga a CLAUDE.md §8, no un recorte silencioso.

Instrumentados (6 ficheros de producción):

### 3.1 `src/services/widget_repository.ts` (MODIFICADO) — sustituye el `console.warn` (línea 6-9)
```ts
import { logWarn } from '@/lib/logger';
// ...
function logWidgetError(op: string, err: unknown): void {
  logWarn('widget_repository', `${op} failed; degrading to in-memory`, { error: String(err) });
}
```
Nada más cambia. `widget_repository.test.ts` **NO se modifica** (mockea `expo-sqlite`; `logWarn` solo dispara en el camino ya fallido, cuyo test solo asierta resiliencia — seguro).

### 3.2 `src/hooks/useSensorHistory.ts` (MODIFICADO) — sustituye el `console.warn` (línea 11-15)
```ts
import { logWarn } from '@/lib/logger';
// ...
function logStorageError(op: string, err: unknown): void {
  logWarn('storage', `${op} failed; degrading to in-memory`, { error: String(err) });
}
```
Sin test propio; su consumidor `DashboardScreen.test.tsx` **mockea `@/hooks/useSensorHistory`** → seguro, sin cambio de test.

### 3.3 `src/services/connection_session.ts` (MODIFICADO) — reescribe `establishSession` (CA4)
`import { logInfo, logError } from '@/lib/logger';`. Cuerpo exacto (preserva orden connect→openSession, propagación y disconnect-de-limpieza):
```ts
export async function establishSession(address, factory = createVgateStack) {
  const stack = factory();
  logInfo('connection_session', 'establishing session', { address });
  try {
    await stack.connector.connect(address);
  } catch (error) {
    logError('connection_session', 'connect failed', { address, error: String(error) });
    throw error;
  }
  try {
    await stack.handler.openSession('extended');
  } catch (error) {
    logError('connection_session', 'openSession failed; disconnecting', { address, error: String(error) });
    await stack.connector.disconnect().catch(() => undefined);
    throw error;
  }
  logInfo('connection_session', 'session established', { address });
  return stack;
}
```
Tag `'connection_session'`. Éxito → 2×`logInfo`; fallo → `logError`. `connection_session.test.ts` **MODIFICADO** (mock del logger + CA4).

### 3.4 `src/hooks/useConnection.ts` (MODIFICADO) — instrumenta `runReconnect` (CA4)
`import { logInfo, logWarn, logError } from '@/lib/logger';`. Puntos exactos dentro de `runReconnect`:
- Línea 35 (catch de `getSavedDevices`): `catch (e) { logWarn('useConnection', 'saved-devices lookup failed; skipping reconnect', { error: String(e) }); return; }`.
- Línea 42-45 (sin dispositivo): antes de `setConnectionStatus('disconnected')` → `logInfo('useConnection', 'no saved device to reconnect');`.
- Línea 47 (antes de `establishSession`): `logInfo('useConnection', 'reconnecting', { address: mostRecent.address });`.
- Línea 55-57 (éxito, tras `setConnectionStatus('connected')`): `logInfo('useConnection', 'reconnected', { name: mostRecent.name });`.
- Línea 59 (catch de conexión): primera línea del catch → `logError('useConnection', 'reconnect failed', { error: String(connectError) });`.
Tag `'useConnection'`. Cubre mount auto-reconnect Y reconnect manual (ambos pasan por `runReconnect`). `useConnection.test.ts` **MODIFICADO** (mock del logger + CA4).

### 3.5 `src/services/ble_scanner.ts` (MODIFICADO) — instrumenta `scan()`/`connect()`/`handleScannedDevice` (CA4)
`import { logInfo, logError } from '@/lib/logger';`. Puntos exactos:
- `scan()` inicio (línea 44, antes de `startDeviceScan`): `logInfo('ble_scanner', 'scan started');`.
- callback de error de scan (línea 46-48): antes de `this.errorListener?.(error)` → `logError('ble_scanner', 'scan error', { error: String(error) });`.
- `setTimeout` de stop (línea 53): dentro del callback → `logInfo('ble_scanner', 'scan stopped');` (junto a `stopDeviceScan()`).
- `handleScannedDevice` (línea 70, antes de `this.deviceFoundListener?.(...)`): `logInfo('ble_scanner', 'device found', { id: device.id, name: device.name });`.
- `connect(address)` reescrito (≤20 líneas, preserva comportamiento):
  ```ts
  async connect(address: string): Promise<void> {
    logInfo('ble_scanner', 'connecting', { address });
    try {
      const device = await this.manager.connectToDevice(address, { timeout: CONNECT_TIMEOUT_MS });
      await device.discoverAllServicesAndCharacteristics();
      logInfo('ble_scanner', 'connected', { address });
    } catch (error) {
      logError('ble_scanner', 'connect failed', { address, error: String(error) });
      throw error;
    }
  }
  ```
Tag `'ble_scanner'`. Éxito (scan started / device found / connected) + fallo (scan error / connect failed). `ble_scanner.test.ts` **MODIFICADO** (mock del logger + CA4).

### 3.6 `src/db/database.ts` (MODIFICADO) — SOLO DDL de `app_logs`, sin logger (evita ciclo)
Ver §4.2. **No importa `@/lib/logger`.**

---

## 4. Nueva tabla `app_logs` (RF2)

### 4.1 `src/db/schema.ts` (MODIFICADO — Dev) — añadir al final, sin tocar lo existente
```ts
/** SPEC 0029: registro estructurado on-device. id autoincremental = orden cronológico de inserción. */
export const APP_LOGS_TABLE = 'app_logs';
export const CREATE_APP_LOGS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${APP_LOGS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    tag TEXT NOT NULL,
    message TEXT NOT NULL,
    meta TEXT,
    timestamp INTEGER NOT NULL
  );
`;
export const CREATE_APP_LOGS_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${APP_LOGS_TABLE}_timestamp
  ON ${APP_LOGS_TABLE} (timestamp);
`;
```
`meta` = `JSON.stringify(Record)` o `NULL`. `timestamp` = epoch ms. `level`/`tag`/`message` NOT NULL.

### 4.2 `src/db/database.ts` (MODIFICADO — Dev) — extender `initConnectionTables` (idempotente)
Añadir ambos nombres al import desde `@/db/schema` y las 2 DDL al FINAL de `initConnectionTables` (tras `discovered_codes`):
```ts
import { /* …existentes…, */ CREATE_APP_LOGS_TABLE_SQL, CREATE_APP_LOGS_INDEX_SQL } from '@/db/schema';
// dentro de initConnectionTables(), al final:
await execAsync(CREATE_APP_LOGS_TABLE_SQL);
await execAsync(CREATE_APP_LOGS_INDEX_SQL);
```
`initConnectionTables` pasa de 5 a **7** llamadas a `execAsync`. **Nada más cambia** (las 5 DDL previas se conservan en orden).

> **§35 — TEST PREEXISTENTE QUE ROMPE (grep hecho):** `src/db/database.test.ts` línea 63 asierta `expect(mockExecCalls).toHaveLength(5)` y valida el orden exacto. Con `app_logs` pasa a **7**. **`database.test.ts` MODIFICADO** (Tests): cambiar a `toHaveLength(7)` y añadir:
> ```ts
> expect(mockExecCalls[5].sql).toContain(`CREATE TABLE IF NOT EXISTS ${APP_LOGS_TABLE}`);
> expect(mockExecCalls[6].sql).toContain('CREATE INDEX IF NOT EXISTS');
> expect(mockExecCalls[6].sql).toContain(APP_LOGS_TABLE);
> ```
> importar `APP_LOGS_TABLE` de `./schema`. Ningún otro test asierta el conteo de `initConnectionTables` (device/widget/discovery repos filtran por SQL específico; las DDL extra auto-succeeden en su mock y no desplazan la cola de resultados — verificado).

---

## 5. `src/lib/log_view.ts` (NUEVO — Dev, CUBIERTO) — presentación pura (CA5 + RF6)

```ts
import type { LogLevel, StoredLogEntry } from '@/services/log_repository';

export type LevelFilter = LogLevel | 'ALL';
export const LOG_FILTERS: readonly LevelFilter[] = ['ALL', 'debug', 'info', 'warn', 'error'];
export const FILTER_LABELS: Record<LevelFilter, string> = {
  ALL: 'Todos', debug: 'Debug', info: 'Info', warn: 'Warn', error: 'Error',
};

/** Filtra por nivel PRESERVANDO el orden (el repo ya devuelve DESC = más reciente primero). */
export function filterLogs(logs: StoredLogEntry[], filter: LevelFilter): StoredLogEntry[] {
  return filter === 'ALL' ? logs : logs.filter((l) => l.level === filter);
}

/** Texto plano para compartir (RF6): una línea por entrada, en el mismo orden recibido. */
export function formatLogsForShare(logs: StoredLogEntry[]): string {
  return logs.map(formatLine).join('\n');
}

function formatLine(l: StoredLogEntry): string {
  const meta = l.meta ? ` ${JSON.stringify(l.meta)}` : '';
  return `${new Date(l.timestamp).toISOString()} [${l.level.toUpperCase()}] ${l.tag}: ${l.message}${meta}`;
}
```

### 5.1 `log_view.test.ts` (NUEVO — Tests) → CA5 + apoyo CA7
- **CA5 orden:** dado `[{id:3,ts:300,level:'error'},{id:2,ts:200,level:'info'},{id:1,ts:100,level:'error'}]` (ya DESC), `filterLogs(logs,'ALL')` devuelve los 3 en el mismo orden; `filterLogs(logs,'error')` devuelve `[id:3, id:1]` (oculta el info, preserva DESC).
- **formatLogsForShare:** contiene el `message` y el `tag` de cada entrada visible; una entrada con `meta` incluye su JSON; `join('\n')` produce N-1 saltos.
- `LOG_FILTERS`/`FILTER_LABELS` cubren los 5 valores.

---

## 6. `src/screens/LogsScreen.tsx` (NUEVO — Dev, CUBIERTO) — presentación (RF5/RF6)

Tokens Revlink desde el minuto 0 (`@/theme/tokens`) — cero hex crudos. `navigation` opcional (patrón HomeScreen/SettingsScreen). `AppHeader` para consistencia con Home/Settings. Funciones ≤20 líneas.

```ts
export function LogsScreen(props?: Partial<LogsScreenProps>): React.JSX.Element;
```
**Imports clave:** `Share` de `react-native`; `getRecentLogs`, `type StoredLogEntry` de `@/services/log_repository`; `filterLogs, formatLogsForShare, LOG_FILTERS, FILTER_LABELS, type LevelFilter` de `@/lib/log_view`; `AppHeader, type HeaderNavTarget`; `useDeviceStore`.

**Estado / hooks:**
```ts
const navigation = props?.navigation;
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const [logs, setLogs] = useState<StoredLogEntry[]>([]);
const [filter, setFilter] = useState<LevelFilter>('ALL');
const startedRef = useRef(false);
```
- **Constante:** `const LOG_VIEW_LIMIT = 200;` (módulo).
- **Montaje (una vez, `startedRef`):** `void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);` (repo resiliente, nunca lanza).
- **`visibleLogs = filterLogs(logs, filter)`** (derivado en render).
- **`handleShare`:** `void Share.share({ message: formatLogsForShare(visibleLogs) });` (RF6). Deshabilitado si `visibleLogs.length === 0`.
- **`handleReload`:** `void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);` (botón refrescar).
- **`handleNavigate`** (menú header): `if (target === 'Home') navigation?.navigate('Home'); if (target === 'Devices') navigation?.navigate('Devices'); if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced'); if (target === 'Settings') navigation?.navigate('Settings');` — `'Logs'` = no-op (ya estás aquí).

**Estructura + testIDs vinculantes** (convención kebab por-pantalla):
- `<View testID="logs-screen" style={{flex:1, backgroundColor: colors.bg}}>` + `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />`.
- **Chips de filtro:** `<View testID="logs-filters">` → por cada `f` de `LOG_FILTERS`: `<Pressable testID={`logs-filter-${f}`} onPress={() => setFilter(f)} …><Text>{FILTER_LABELS[f]}</Text></Pressable>` (estilo activo si `f === filter`, tokens `accentDim`/`accentLine`, igual que los chips de `TelemetryAdvancedScreen`).
- **Acciones:** `<Pressable testID="logs-reload-button" onPress={handleReload}>` y `<Pressable testID="logs-share-button" disabled={visibleLogs.length === 0} onPress={handleShare}>` (label "Compartir registros").
- **Vacío:** si `visibleLogs.length === 0` → `<Text testID="logs-empty">Sin registros</Text>`.
- **Lista:** `<ScrollView testID="logs-list">` → por cada `l` de `visibleLogs`:
  - `<View testID={`logs-row-${l.id}`}>`:
    - `<Text testID={`logs-row-${l.id}-time`}>{new Date(l.timestamp).toLocaleTimeString()}</Text>`
    - `<Text testID={`logs-row-${l.id}-tag`}>{l.tag}</Text>`
    - `<Text testID={`logs-row-${l.id}-message`}>{l.message}</Text>`
    - chip de nivel: `<Text testID={`logs-row-${l.id}-level`} style={levelColor(l.level)}>{l.level.toUpperCase()}</Text>` (color por nivel con tokens: error→`danger`, warn→`warn`, info→`accent`, debug→`muted`).

### 6.1 `LogsScreen.test.tsx` (NUEVO — Tests) → CA5 (integración) + CA7
Mocks: `jest.mock('@/services/log_repository', () => ({ getRecentLogs: jest.fn() }))`; `Share` vía `import { Share } from 'react-native'; jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never)`. Reset `device_store` en `beforeEach`.
- **Carga al montar:** `getRecentLogs` resuelve `[{id:2,level:'error',tag:'ble_scanner',message:'connect failed',timestamp:200},{id:1,level:'info',tag:'connection_session',message:'session established',timestamp:100}]` (DESC) → `logs-row-2` y `logs-row-1` presentes; `logs-row-2` (más reciente) aparece antes en el árbol.
- **CA5 filtro:** press `logs-filter-error` → `logs-row-2` visible, `logs-row-1` (info) ausente. press `logs-filter-ALL` → ambos.
- **CA7 compartir:** con logs cargados, press `logs-share-button` → `Share.share` llamado 1 vez con `{ message: expect.stringContaining('connect failed') }` (y contiene también `session established` cuando el filtro es ALL).
- **Vacío:** `getRecentLogs` resuelve `[]` → `logs-empty` presente y `logs-share-button` deshabilitado.
- **Nav header:** press `header-menu-trigger` → `header-menu-item-Home` → `navigation.navigate('Home')` (patrón CA6/HomeScreen).

---

## 7. Navegación + activación del enlace "Registros" (RF5/CA6)

### 7.1 `src/navigation/types.ts` (MODIFICADO — Dev)
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined; Settings: undefined;
  Logs: undefined;                               // NUEVO
};
export type LogsScreenProps = NativeStackScreenProps<RootStackParamList, 'Logs'>;   // NUEVO
```

### 7.2 `src/navigation/RootNavigator.tsx` (MODIFICADO — Dev)
```ts
import { LogsScreen } from '@/screens/LogsScreen';
// tras <Stack.Screen name="Settings" .../>:
<Stack.Screen name="Logs" component={LogsScreen} options={{ title: 'Registros' }} />
```

### 7.3 `src/components/AppHeader.tsx` (MODIFICADO — Dev) — 2 cambios
- `HeaderNavTarget` (línea 22): añadir `'Logs'`:
  ```ts
  export type HeaderNavTarget = 'Home' | 'Devices' | 'TelemetryAdvanced' | 'Settings' | 'Logs';
  ```
- `HEADER_MENU_ITEMS` (línea 32-37): añadir como último enlace (antes de logout, que se renderiza aparte):
  ```ts
  { key: 'Logs', label: 'Registros', placeholder: false },
  ```
  Orden final: Home, Dispositivos, Telemetría avanzada, Ajustes, **Registros** (5 items, ninguno placeholder).

> **§35 — TEST PREEXISTENTE QUE ROMPE:** `src/components/AppHeader.test.tsx` línea 73 asierta `expect(HEADER_MENU_ITEMS).toHaveLength(4)`. **AppHeader.test.tsx MODIFICADO** (Tests): cambiar a `toHaveLength(5)`; el test data-driven de items/notas se auto-adapta (Registros no es placeholder); añadir un caso clonando el de "Telemetría avanzada": press `header-menu-item-Logs` → `onNavigate('Logs')` + menú cerrado. El comentario de cabecera "4 links" queda stale → actualizar a "5 links".

### 7.4 `src/screens/HomeScreen.tsx` (MODIFICADO — Dev) — cablear nav a Logs
`handleNavigate` (línea 49-54): añadir `if (target === 'Logs') navigation?.navigate('Logs');`.

> **§35 — TEST A EXTENDER:** `src/screens/HomeScreen.test.tsx` **MODIFICADO** (Tests): añadir un caso (clon del de "Ajustes", línea 165-173): press `header-menu-trigger` → `header-menu-item-Logs` → `navigation.navigate('Logs')`. Conserva todo lo previo.

### 7.5 `src/screens/SettingsScreen.tsx` (MODIFICADO — Dev) — cablear nav a Logs
`handleNavigate` (línea 100-104): añadir `if (target === 'Logs') navigation?.navigate('Logs');`. `SettingsScreen.test.tsx` **NO se modifica** (no asierta exhaustividad de nav; una rama extra es inerte para sus casos). *(TelemetryAdvancedScreen no renderiza AppHeader → sin cambio.)*

---

## 8. Cambios de configuración / dependencias

- **Cero dependencias nuevas.** `Share` es API núcleo de `react-native` (ya presente); `expo-sqlite` ya está. No se añade `expo-file-system`/`expo-sharing`/librería de logging.
- **`jest.config.js` — SIN CAMBIOS.** `logger.ts`, `log_repository.ts`, `log_view.ts`, `LogsScreen.tsx` están todos cubiertos por sus tests → NO se excluyen de `collectCoverageFrom`. No hay ports verbatim nuevos.
- `tsconfig.json`: sin cambios (`resolveJsonModule`/`strict` ya presentes).
- **No se toca** `packages/backend/src`.

---

## 9. Plan fichero-por-fichero (Dev / Tests disjuntos)

### 9.1 Producción (Dev)
| Fichero | Acción |
|---|---|
| `src/services/log_repository.ts` | NUEVO (§2) |
| `src/lib/logger.ts` | NUEVO (§1) |
| `src/lib/log_view.ts` | NUEVO (§5) |
| `src/screens/LogsScreen.tsx` | NUEVO (§6) |
| `src/db/schema.ts` | MODIFICADO (+app_logs, §4.1) |
| `src/db/database.ts` | MODIFICADO (+2 DDL en initConnectionTables, §4.2 — SIN logger) |
| `src/services/widget_repository.ts` | MODIFICADO (console.warn→logWarn, §3.1) |
| `src/hooks/useSensorHistory.ts` | MODIFICADO (console.warn→logWarn, §3.2) |
| `src/services/connection_session.ts` | MODIFICADO (logInfo/logError, §3.3) |
| `src/hooks/useConnection.ts` | MODIFICADO (logInfo/logWarn/logError, §3.4) |
| `src/services/ble_scanner.ts` | MODIFICADO (logInfo/logError, §3.5) |
| `src/navigation/types.ts` | MODIFICADO (+Logs, §7.1) |
| `src/navigation/RootNavigator.tsx` | MODIFICADO (+Stack.Screen Logs, §7.2) |
| `src/components/AppHeader.tsx` | MODIFICADO (+item Registros + HeaderNavTarget, §7.3) |
| `src/screens/HomeScreen.tsx` | MODIFICADO (handleNavigate → Logs, §7.4) |
| `src/screens/SettingsScreen.tsx` | MODIFICADO (handleNavigate → Logs, §7.5) |

### 9.2 Tests (Tests)
| Fichero | Acción | Cubre |
|---|---|---|
| `src/services/log_repository.test.ts` | NUEVO | CA1 (insert) + CA3 (purga) |
| `src/lib/logger.test.ts` | NUEVO | CA1 (boundary) + CA2 (no-throw) |
| `src/lib/log_view.test.ts` | NUEVO | CA5 (filtro puro) + formato share |
| `src/screens/LogsScreen.test.tsx` | NUEVO | CA5 (integración) + CA7 (Share) |
| `src/services/connection_session.test.ts` | MODIFICADO | +mock logger + CA4 |
| `src/hooks/useConnection.test.ts` | MODIFICADO | +mock logger + CA4 |
| `src/services/ble_scanner.test.ts` | MODIFICADO | +mock logger + CA4 |
| `src/db/database.test.ts` | MODIFICADO | 5→7 DDL (§4.2) |
| `src/components/AppHeader.test.tsx` | MODIFICADO | 4→5 items + press Logs → onNavigate('Logs') (CA6) |
| `src/screens/HomeScreen.test.tsx` | MODIFICADO | navigate('Logs') (CA6) |

**Mock estándar del logger** (a añadir arriba en `connection_session.test.ts`, `useConnection.test.ts`, `ble_scanner.test.ts`) — obligatorio por §0:
```ts
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(),
}));
// para CA4, importar las fns mockeadas y asertar, p.ej.:
import { logInfo, logError } from '@/lib/logger';
// ...tras ejercer el éxito: expect(logInfo).toHaveBeenCalledWith('connection_session', 'session established', expect.any(Object));
// ...tras forzar el fallo:  expect(logError).toHaveBeenCalledWith('connection_session', expect.stringContaining('failed'), expect.any(Object));
```
CA4 asierta la **llamada al logger con tag+nivel correctos**, NO el texto exacto del mensaje (usar `stringContaining`/`expect.any` salvo el tag). Las aserciones previas de cada test se conservan íntegras.

**Disjunción Dev↔Tests:** Dev escribe SOLO `src/**` de producción; Tests SOLO `*.test.ts(x)`. Ningún fichero en ambas columnas.

---

## 10. Riesgos + qué NO se toca

1. **Seguridad del logger en tests (§0)** — el `execAsync` real sin mock cuelga y filtra un `TypeError` que contamina tests posteriores. Mitigado: (a) los 3 tests de módulos instrumentados sin mock de `expo-sqlite` mockean `@/lib/logger`; (b) `database.ts` no importa el logger (sin ciclo); (c) el logger es fire-and-forget con `.catch()` y `try` externo. **Verificado empíricamente**, no supuesto.
2. **Flood de polling (§3, decisión de alcance)** — `sensor_reader`/`useLiveReadings`/`device_repository` NO se instrumentan; CA4 satisfecha por los 3 subsistemas de evento discreto. Docs marca CA4 con la nota.
3. **CA9 (manual)** — "tras usar la app en un dispositivo real, la pantalla muestra los eventos con timestamps coherentes" — **verificación manual del usuario**, no se cierra con tests headless. Queda `[ ]` con nota.
4. **`app_logs` sin FK a vehículo/sesión** — es un log transversal plano, a propósito (OCP: un tag nuevo no toca `logger.ts`/`log_repository.ts`).

**NO se toca:** `packages/backend/src`, `jest.config.js`, `package.json`, `tsconfig.json`. No se añade ninguna dependencia.

---

## 11. Worked example verificado (CA3 — purgeOld) — calculado, no estimado

`LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000`. Cálculo: `24*60*60 = 86_400` s/día; `*1000 = 86_400_000` ms/día; `*3 = 259_200_000` ms. ✓
Con `now = 1_000_000_000_000`:
- cutoff = `1_000_000_000_000 − 259_200_000 = 999_740_800_000`. (Resta: `…000_000 − …200_000` sobre los últimos 9 dígitos: `000_000_000 − 259_200_000 = -259_200_000` → toma 1 del `1_000` de miles-de-millón: `1_000_000_000_000 → 999_740_800_000`.) ✓
- 1er DELETE param `[999_740_800_000]`: una fila con `timestamp = 999_740_799_999` (< cutoff) se borra; con `timestamp = 999_740_800_000` (== cutoff) **no** se borra (WHERE estricto `<`). ✓
- 2º DELETE param `[5000]`: con 5001 filas presentes, `id NOT IN (… ORDER BY id DESC LIMIT 5000)` conserva los 5000 id más altos y borra 1 (el id más bajo). Con ≤5000 filas, borra 0. ✓

Estos son los oráculos exactos que `log_repository.test.ts` transcribe.
