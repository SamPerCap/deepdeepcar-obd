# SPEC 0029 — Architecture Contract (On-device structured logging + log viewer/exporter)

Cross-cutting feature. A fire-and-forget logger with SQLite persistence, instrumentation of the connection/scanning subsystems, and a "Registros" (Logs) screen with level filter and sharing via core `Share`.

Tests and Dev work **in parallel on disjoint files** (co-located `*.test.ts(x)` vs. `src/`) against the exact contracts of this document — green-on-the-first-try. Conventions confirmed against the real code (not assumed):

- **Co-located tests**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. Alias `@/*` → `packages/mobile/src/*`.
- `preset:'jest-expo'`, global `coverageThreshold` 80%. `expo-sqlite` is **NOT** auto-mocked (there is no `jest.setup`): each persistence test mocks `expo-sqlite` with the EXACT pattern of `src/services/widget_repository.test.ts` (DDL auto-success + result queue + `mockFailNext`).
- `SQLite.SQLResultSet.rows._array` is the row shape. `rowsAffected` available.
- Verified baseline: **310 tests** pass today (not 279 as the old SPEC text says).

---

## 0. CRITICAL LOGGER SAFETY FINDING (the risk point of this SPEC) — verified empirically

`expo-sqlite` was probed without a mock under `jest-expo` (probe discarded after measuring):

1. `SQLite.openDatabase('coche.db')` **does NOT throw** when loading the module — it returns a real `WebSQLDatabase` (`exec`/`execAsync`/`_db`…). Importing `@/db/database` in a test without a mock is safe **at import level**.
2. **BUT** `execAsync(...)` without a mock **never resolves or rejects**: the absent native driver throws `TypeError: Cannot read properties of undefined (reading 'map')` **asynchronously inside expo's transaction queue**, outside our `Promise` (the `resolve`/`reject` callbacks are not called). That error escapes as an uncatchable exception.
3. **Demonstrated cross-contamination:** a module that calls a fire-and-forget logger (`void insertLog(e).catch(()=>{})`) that reaches the real `execAsync` **breaks a LATER test of the same file** — the asynchronous `TypeError` surfaces and jest attributes it to whichever test is running at that instant. A `try/catch` + `.catch()` does **not** contain it (the throw does not go through our promise).

**Design consequence (binding):** the logger **cannot reach the real `execAsync` in existing tests without a mock**. Therefore:
- Every test that **exercises an instrumented module without mocking `expo-sqlite`** MUST mock `@/lib/logger` (exact list in §9). It is the pattern already used in the repo for cross-cutting deps (HomeScreen mocks `useConnection`/`useLiveReadings`).
- The tests that already mock `expo-sqlite` (widget/device/discovery/database/storage) are safe: the logger's `execAsync` would use that mock (which calls `success`/`error` cleanly, without the `TypeError`).
- **`db/database.ts` does NOT import the logger** (avoids the cycle `database→logger→log_repository→database`): it only receives the `app_logs` DDL.

---

## 1. `src/lib/logger.ts` (NEW — Dev, COVERED) — fire-and-forget public API (FR1)

```ts
import { insertLog, type LogEntry, type LogLevel } from '@/services/log_repository';

export type { LogEntry, LogLevel };            // re-export for consumers

declare const __DEV__: boolean;

/** Shared core: builds the entry, mirrors it to the console if __DEV__, and fires
 *  the persistence WITHOUT awaiting or propagating. NEVER throws (everything caught). ≤20 lines. */
function emit(level: LogLevel, tag: string, message: string, meta?: Record<string, unknown>): void {
  const entry: LogEntry = { level, tag, message, meta, timestamp: Date.now() };
  try {
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      // eslint-disable-next-line no-console
      console[level === 'debug' ? 'log' : level](`[${tag}] ${message}`, meta ?? '');
    }
    void insertLog(entry).catch(() => undefined);   // fire-and-forget; never re-throws
  } catch {
    /* the logger can never be the cause of a crash (NFR) */
  }
}

export function logDebug(tag: string, message: string, meta?: Record<string, unknown>): void { emit('debug', tag, message, meta); }
export function logInfo (tag: string, message: string, meta?: Record<string, unknown>): void { emit('info',  tag, message, meta); }
export function logWarn (tag: string, message: string, meta?: Record<string, unknown>): void { emit('warn',  tag, message, meta); }
export function logError(tag: string, message: string, meta?: Record<string, unknown>): void { emit('error', tag, message, meta); }
```

**Contract notes:**
- Public signature of the 4 functions: `(tag: string, message: string, meta?: Record<string, unknown>): void`. **They return `void`, are synchronous, never throw.** Persistence is fired without await (fire-and-forget), just like `useSensorHistory.persist()`.
- `console[...]` maps `debug→log`, `info→info`, `warn→warn`, `error→error` (avoids `console.debug`, which jest silences). Only if `__DEV__`.
- `LogLevel`/`LogEntry` are DEFINED in `log_repository.ts` (§2) and re-exported here; the runtime import direction is single `logger → log_repository` (no cycle).

### 1.1 `logger.test.ts` (NEW — Tests) → AC1 (boundary) + AC2
`jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn() }))`. `beforeEach`: `jest.clearAllMocks()`.
- **AC1 (boundary):** `logInfo('ble_scanner', 'scan started')` → `insertLog` called once with `expect.objectContaining({ level:'info', tag:'ble_scanner', message:'scan started', meta: undefined, timestamp: expect.any(Number) })`. Repeat for `logDebug`/`logWarn`/`logError` (correct level) and one with `meta` (`{ address:'AA' }` → passed as is, not serialized here).
- **AC2:** `(insertLog as jest.Mock).mockRejectedValue(new Error('sql fail'))` → `expect(() => logError('t','m')).not.toThrow()`; and no uncaught rejection must remain (`await new Promise(r => setTimeout(r, 0))` and the test passes cleanly — the `.catch()` swallows it).
- Optional (`__DEV__` mirror): not essential for AC; if covered, spy on `console`.

---

## 2. `src/services/log_repository.ts` (NEW — Dev, COVERED) — SQLite persistence (FR3)

Same `execAsync`/`initConnectionTables`/`rows._array` pattern as `widget_repository.ts`. **Reuses `initConnectionTables()`** (which in §4 also creates `app_logs`) — it does not introduce a second persistence engine.

```ts
import { execAsync, initConnectionTables } from '@/db/database';
import { APP_LOGS_TABLE } from '@/db/schema';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/** Write shape (logger → repo). meta is serialized to a nullable JSON string. */
export interface LogEntry {
  level: LogLevel;
  tag: string;
  message: string;
  meta?: Record<string, unknown>;
  timestamp: number;                 // epoch ms (set by the logger with Date.now())
}

/** Read shape (repo → screen): LogEntry + row id for the React key. */
export interface StoredLogEntry extends LogEntry { id: number; }

/** Retention (FR2): 3 days of age AND hard cap of 5000 rows (whichever is reached first). */
export const LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;   // 259_200_000
export const LOG_MAX_ROWS = 5000;

interface LogRow {
  id: number; level: string; tag: string; message: string; meta: string | null; timestamp: number;
}

/** Inserts an entry. PROPAGATES on SQL failure (the logger swallows it with .catch — SRP: the repo does not decide policy). */
export async function insertLog(entry: LogEntry): Promise<void>;

/** Latest `limit` records (timestamp DESC, id DESC). Optional level filter.
 *  Resilient: [] on any SQL failure (loadPinnedWidgets pattern). */
export async function getRecentLogs(limit: number, levelFilter?: LogLevel): Promise<StoredLogEntry[]>;

/** Purge by age and by row cap. `now` injectable for deterministic tests.
 *  Resilient: never throws (swallows SQL failure — the purge is housekeeping, not critical). */
export async function purgeOld(now?: number): Promise<void>;
```

**EXACT SQL (binding oracles for Tests):**

- `insertLog(entry)`:
  1. `await initConnectionTables();`
  2. ```sql
     INSERT INTO app_logs (level, tag, message, meta, timestamp) VALUES (?, ?, ?, ?, ?)
     ```
     params: `[entry.level, entry.tag, entry.message, entry.meta ? JSON.stringify(entry.meta) : null, entry.timestamp]`.
  3. SQL failure → **propagates** (no try/catch here).

- `getRecentLogs(limit, levelFilter?)`:
  1. `try { await initConnectionTables();`
  2. Without filter:
     ```sql
     SELECT id, level, tag, message, meta, timestamp FROM app_logs ORDER BY timestamp DESC, id DESC LIMIT ?
     ```
     params `[limit]`.
     With filter:
     ```sql
     SELECT id, level, tag, message, meta, timestamp FROM app_logs WHERE level = ? ORDER BY timestamp DESC, id DESC LIMIT ?
     ```
     params `[levelFilter, limit]`.
  3. Map each `row: LogRow` → `StoredLogEntry` with `rowToEntry` (below).
  4. `} catch { return []; }` (resilient).

- `purgeOld(now = Date.now())`:
  1. `try { await initConnectionTables();`
  2. Purge by age:
     ```sql
     DELETE FROM app_logs WHERE timestamp < ?
     ```
     params `[now - LOG_RETENTION_MS]`.
  3. Purge by row cap (keeps the 5000 most recent by id):
     ```sql
     DELETE FROM app_logs WHERE id NOT IN (SELECT id FROM app_logs ORDER BY id DESC LIMIT ?)
     ```
     params `[LOG_MAX_ROWS]`.
  4. `} catch { /* housekeeping, never throws */ }`.

- `rowToEntry(row: LogRow): StoredLogEntry` — **defensive JSON.parse of `meta`** (string→object; `null`→`undefined`; invalid parse→`undefined`):
  ```ts
  function rowToEntry(row: LogRow): StoredLogEntry {
    let meta: Record<string, unknown> | undefined;
    if (row.meta) { try { meta = JSON.parse(row.meta) as Record<string, unknown>; } catch { meta = undefined; } }
    return { id: row.id, level: row.level as LogLevel, tag: row.tag, message: row.message, meta, timestamp: row.timestamp };
  }
  ```

### 2.1 `log_repository.test.ts` (NEW — Tests) → AC1 (persistence) + AC3
Mock `expo-sqlite` with the pattern of `widget_repository.test.ts` (DDL auto-success + `mockResultQueue`/`mockFailNext`). Cases:
- **AC1 insert:** `insertLog({ level:'error', tag:'ble_scanner', message:'connect failed', meta:{ address:'AA', error:'x' }, timestamp: 1699999999999 })` → there is an `INSERT INTO app_logs` whose params are `['error','ble_scanner','connect failed','{"address":"AA","error":"x"}',1699999999999]`.
- **AC1 insert meta null:** `meta` absent → 5th param `null`.
- **getRecentLogs without filter:** `queueResult({ rows: { _array: [{ id:2, level:'warn', tag:'t', message:'m', meta:null, timestamp:200 }, { id:1, level:'info', tag:'t', message:'m2', meta:'{"a":1}', timestamp:100 }], length:2 } })` → returns 2 `StoredLogEntry`; `[0].id===2`, `[0].meta===undefined`, `[1].meta` is `{ a:1 }`. The SELECT contains `ORDER BY timestamp DESC` and `LIMIT ?` with param `[limit]`.
- **getRecentLogs with filter:** `getRecentLogs(50, 'error')` → SELECT contains `WHERE level = ?`, params `['error', 50]`.
- **getRecentLogs resilient:** `mockFailNext = true` → `resolves.toEqual([])`.
- **AC3 purgeOld (exact oracle):** `purgeOld(1_000_000_000_000)` → exactly 2 `DELETE FROM app_logs`:
  - 1st: `WHERE timestamp < ?` with param `[999_740_800_000]`  *(1_000_000_000_000 − 259_200_000 — see worked example §11)*.
  - 2nd: contains `id NOT IN (SELECT id FROM app_logs ORDER BY id DESC LIMIT ?)` with param `[5000]`.
- **purgeOld resilient:** `mockFailNext = true` → `resolves.toBeUndefined()` (does not throw).

---

## 3. Subsystem instrumentation (FR4) — EXACT points

> **AC4/FR4 scope reconciliation (architect decision, binding):** the **high-frequency polling paths are NOT instrumented** — `sensor_reader.ts` (called ~1×/s per DID) and `useLiveReadings.ts` (tick ~1×/s) would produce a **flood** that, with the 5000-row purge, would **evict within minutes the WARN/ERROR entries** that the feature exists to preserve — it violates the NFR "the logger can never be the cause of problems" and the very purpose of the viewer. `device_repository.ts` is not instrumented either: it is a data layer that **propagates** (does not swallow), and its failures are already recorded one level up in `useConnection` (`getSavedDevices` catch). AC4 (success+failure) is **fully satisfied by the 3 discrete-event subsystems**: `connection_session`, `useConnection`, `ble_scanner`. Docs will mark AC4 with this note; Tests asserts AC4 on those 3 modules (NOT on sensor_reader). It is a FR/AC reconciliation analogous to CLAUDE.md §8, not a silent cut.

Instrumented (6 production files):

### 3.1 `src/services/widget_repository.ts` (MODIFIED) — replaces the `console.warn` (lines 6-9)
```ts
import { logWarn } from '@/lib/logger';
// ...
function logWidgetError(op: string, err: unknown): void {
  logWarn('widget_repository', `${op} failed; degrading to in-memory`, { error: String(err) });
}
```
Nothing else changes. `widget_repository.test.ts` is **NOT modified** (it mocks `expo-sqlite`; `logWarn` only fires on the already failing path, whose test only asserts resilience — safe).

### 3.2 `src/hooks/useSensorHistory.ts` (MODIFIED) — replaces the `console.warn` (lines 11-15)
```ts
import { logWarn } from '@/lib/logger';
// ...
function logStorageError(op: string, err: unknown): void {
  logWarn('storage', `${op} failed; degrading to in-memory`, { error: String(err) });
}
```
No test of its own; its consumer `DashboardScreen.test.tsx` **mocks `@/hooks/useSensorHistory`** → safe, no test change.

### 3.3 `src/services/connection_session.ts` (MODIFIED) — rewrites `establishSession` (AC4)
`import { logInfo, logError } from '@/lib/logger';`. Exact body (preserves connect→openSession order, propagation and cleanup disconnect):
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
Tag `'connection_session'`. Success → 2×`logInfo`; failure → `logError`. `connection_session.test.ts` **MODIFIED** (logger mock + AC4).

### 3.4 `src/hooks/useConnection.ts` (MODIFIED) — instruments `runReconnect` (AC4)
`import { logInfo, logWarn, logError } from '@/lib/logger';`. Exact points inside `runReconnect`:
- Line 35 (catch of `getSavedDevices`): `catch (e) { logWarn('useConnection', 'saved-devices lookup failed; skipping reconnect', { error: String(e) }); return; }`.
- Line 42-45 (no device): before `setConnectionStatus('disconnected')` → `logInfo('useConnection', 'no saved device to reconnect');`.
- Line 47 (before `establishSession`): `logInfo('useConnection', 'reconnecting', { address: mostRecent.address });`.
- Line 55-57 (success, after `setConnectionStatus('connected')`): `logInfo('useConnection', 'reconnected', { name: mostRecent.name });`.
- Line 59 (connection catch): first line of the catch → `logError('useConnection', 'reconnect failed', { error: String(connectError) });`.
Tag `'useConnection'`. Covers mount auto-reconnect AND manual reconnect (both go through `runReconnect`). `useConnection.test.ts` **MODIFIED** (logger mock + AC4).

### 3.5 `src/services/ble_scanner.ts` (MODIFIED) — instruments `scan()`/`connect()`/`handleScannedDevice` (AC4)
`import { logInfo, logError } from '@/lib/logger';`. Exact points:
- `scan()` start (line 44, before `startDeviceScan`): `logInfo('ble_scanner', 'scan started');`.
- scan error callback (line 46-48): before `this.errorListener?.(error)` → `logError('ble_scanner', 'scan error', { error: String(error) });`.
- stop `setTimeout` (line 53): inside the callback → `logInfo('ble_scanner', 'scan stopped');` (next to `stopDeviceScan()`).
- `handleScannedDevice` (line 70, before `this.deviceFoundListener?.(...)`): `logInfo('ble_scanner', 'device found', { id: device.id, name: device.name });`.
- `connect(address)` rewritten (≤20 lines, preserves behavior):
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
Tag `'ble_scanner'`. Success (scan started / device found / connected) + failure (scan error / connect failed). `ble_scanner.test.ts` **MODIFIED** (logger mock + AC4).

### 3.6 `src/db/database.ts` (MODIFIED) — ONLY the `app_logs` DDL, no logger (avoids cycle)
See §4.2. **Does not import `@/lib/logger`.**

---

## 4. New `app_logs` table (FR2)

### 4.1 `src/db/schema.ts` (MODIFIED — Dev) — add at the end, without touching the existing content
```ts
/** SPEC 0029: structured on-device log. autoincrement id = chronological insertion order. */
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
`meta` = `JSON.stringify(Record)` or `NULL`. `timestamp` = epoch ms. `level`/`tag`/`message` NOT NULL.

### 4.2 `src/db/database.ts` (MODIFIED — Dev) — extend `initConnectionTables` (idempotent)
Add both names to the import from `@/db/schema` and the 2 DDLs at the END of `initConnectionTables` (after `discovered_codes`):
```ts
import { /* …existing…, */ CREATE_APP_LOGS_TABLE_SQL, CREATE_APP_LOGS_INDEX_SQL } from '@/db/schema';
// inside initConnectionTables(), at the end:
await execAsync(CREATE_APP_LOGS_TABLE_SQL);
await execAsync(CREATE_APP_LOGS_INDEX_SQL);
```
`initConnectionTables` goes from 5 to **7** calls to `execAsync`. **Nothing else changes** (the 5 previous DDLs are kept in order).

> **§35 — PRE-EXISTING TEST THAT BREAKS (grep done):** `src/db/database.test.ts` line 63 asserts `expect(mockExecCalls).toHaveLength(5)` and validates the exact order. With `app_logs` it becomes **7**. **`database.test.ts` MODIFIED** (Tests): change to `toHaveLength(7)` and add:
> ```ts
> expect(mockExecCalls[5].sql).toContain(`CREATE TABLE IF NOT EXISTS ${APP_LOGS_TABLE}`);
> expect(mockExecCalls[6].sql).toContain('CREATE INDEX IF NOT EXISTS');
> expect(mockExecCalls[6].sql).toContain(APP_LOGS_TABLE);
> ```
> import `APP_LOGS_TABLE` from `./schema`. No other test asserts the count of `initConnectionTables` (device/widget/discovery repos filter by specific SQL; the extra DDLs auto-succeed in their mock and do not shift the result queue — verified).

---

## 5. `src/lib/log_view.ts` (NEW — Dev, COVERED) — pure presentation (AC5 + FR6)

```ts
import type { LogLevel, StoredLogEntry } from '@/services/log_repository';

export type LevelFilter = LogLevel | 'ALL';
export const LOG_FILTERS: readonly LevelFilter[] = ['ALL', 'debug', 'info', 'warn', 'error'];
export const FILTER_LABELS: Record<LevelFilter, string> = {
  ALL: 'Todos', debug: 'Debug', info: 'Info', warn: 'Warn', error: 'Error',
};

/** Filters by level PRESERVING order (the repo already returns DESC = most recent first). */
export function filterLogs(logs: StoredLogEntry[], filter: LevelFilter): StoredLogEntry[] {
  return filter === 'ALL' ? logs : logs.filter((l) => l.level === filter);
}

/** Plain text for sharing (FR6): one line per entry, in the same order received. */
export function formatLogsForShare(logs: StoredLogEntry[]): string {
  return logs.map(formatLine).join('\n');
}

function formatLine(l: StoredLogEntry): string {
  const meta = l.meta ? ` ${JSON.stringify(l.meta)}` : '';
  return `${new Date(l.timestamp).toISOString()} [${l.level.toUpperCase()}] ${l.tag}: ${l.message}${meta}`;
}
```

### 5.1 `log_view.test.ts` (NEW — Tests) → AC5 + support for AC7
- **AC5 order:** given `[{id:3,ts:300,level:'error'},{id:2,ts:200,level:'info'},{id:1,ts:100,level:'error'}]` (already DESC), `filterLogs(logs,'ALL')` returns the 3 in the same order; `filterLogs(logs,'error')` returns `[id:3, id:1]` (hides the info, preserves DESC).
- **formatLogsForShare:** contains the `message` and `tag` of each visible entry; an entry with `meta` includes its JSON; `join('\n')` produces N-1 line breaks.
- `LOG_FILTERS`/`FILTER_LABELS` cover the 5 values.

---

## 6. `src/screens/LogsScreen.tsx` (NEW — Dev, COVERED) — presentation (FR5/FR6)

Revlink tokens from minute 0 (`@/theme/tokens`) — zero raw hex values. Optional `navigation` (HomeScreen/SettingsScreen pattern). `AppHeader` for consistency with Home/Settings. Functions ≤20 lines.

```ts
export function LogsScreen(props?: Partial<LogsScreenProps>): React.JSX.Element;
```
**Key imports:** `Share` from `react-native`; `getRecentLogs`, `type StoredLogEntry` from `@/services/log_repository`; `filterLogs, formatLogsForShare, LOG_FILTERS, FILTER_LABELS, type LevelFilter` from `@/lib/log_view`; `AppHeader, type HeaderNavTarget`; `useDeviceStore`.

**State / hooks:**
```ts
const navigation = props?.navigation;
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const [logs, setLogs] = useState<StoredLogEntry[]>([]);
const [filter, setFilter] = useState<LevelFilter>('ALL');
const startedRef = useRef(false);
```
- **Constant:** `const LOG_VIEW_LIMIT = 200;` (module).
- **Mount (once, `startedRef`):** `void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);` (resilient repo, never throws).
- **`visibleLogs = filterLogs(logs, filter)`** (derived at render).
- **`handleShare`:** `void Share.share({ message: formatLogsForShare(visibleLogs) });` (FR6). Disabled if `visibleLogs.length === 0`.
- **`handleReload`:** `void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);` (refresh button).
- **`handleNavigate`** (header menu): `if (target === 'Home') navigation?.navigate('Home'); if (target === 'Devices') navigation?.navigate('Devices'); if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced'); if (target === 'Settings') navigation?.navigate('Settings');` — `'Logs'` = no-op (you are already here).

**Binding structure + testIDs** (per-screen kebab convention):
- `<View testID="logs-screen" style={{flex:1, backgroundColor: colors.bg}}>` + `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />`.
- **Filter chips:** `<View testID="logs-filters">` → for each `f` of `LOG_FILTERS`: `<Pressable testID={`logs-filter-${f}`} onPress={() => setFilter(f)} …><Text>{FILTER_LABELS[f]}</Text></Pressable>` (active style if `f === filter`, tokens `accentDim`/`accentLine`, same as the chips of `TelemetryAdvancedScreen`).
- **Actions:** `<Pressable testID="logs-reload-button" onPress={handleReload}>` and `<Pressable testID="logs-share-button" disabled={visibleLogs.length === 0} onPress={handleShare}>` (label "Compartir registros").
- **Empty:** if `visibleLogs.length === 0` → `<Text testID="logs-empty">Sin registros</Text>`.
- **List:** `<ScrollView testID="logs-list">` → for each `l` of `visibleLogs`:
  - `<View testID={`logs-row-${l.id}`}>`:
    - `<Text testID={`logs-row-${l.id}-time`}>{new Date(l.timestamp).toLocaleTimeString()}</Text>`
    - `<Text testID={`logs-row-${l.id}-tag`}>{l.tag}</Text>`
    - `<Text testID={`logs-row-${l.id}-message`}>{l.message}</Text>`
    - level chip: `<Text testID={`logs-row-${l.id}-level`} style={levelColor(l.level)}>{l.level.toUpperCase()}</Text>` (color per level with tokens: error→`danger`, warn→`warn`, info→`accent`, debug→`muted`).

### 6.1 `LogsScreen.test.tsx` (NEW — Tests) → AC5 (integration) + AC7
Mocks: `jest.mock('@/services/log_repository', () => ({ getRecentLogs: jest.fn() }))`; `Share` via `import { Share } from 'react-native'; jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never)`. Reset `device_store` in `beforeEach`.
- **Load on mount:** `getRecentLogs` resolves `[{id:2,level:'error',tag:'ble_scanner',message:'connect failed',timestamp:200},{id:1,level:'info',tag:'connection_session',message:'session established',timestamp:100}]` (DESC) → `logs-row-2` and `logs-row-1` present; `logs-row-2` (most recent) appears earlier in the tree.
- **AC5 filter:** press `logs-filter-error` → `logs-row-2` visible, `logs-row-1` (info) absent. Press `logs-filter-ALL` → both.
- **AC7 share:** with logs loaded, press `logs-share-button` → `Share.share` called once with `{ message: expect.stringContaining('connect failed') }` (and also containing `session established` when the filter is ALL).
- **Empty:** `getRecentLogs` resolves `[]` → `logs-empty` present and `logs-share-button` disabled.
- **Header nav:** press `header-menu-trigger` → `header-menu-item-Home` → `navigation.navigate('Home')` (AC6/HomeScreen pattern).

---

## 7. Navigation + activation of the "Registros" link (FR5/AC6)

### 7.1 `src/navigation/types.ts` (MODIFIED — Dev)
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined; Settings: undefined;
  Logs: undefined;                               // NEW
};
export type LogsScreenProps = NativeStackScreenProps<RootStackParamList, 'Logs'>;   // NEW
```

### 7.2 `src/navigation/RootNavigator.tsx` (MODIFIED — Dev)
```ts
import { LogsScreen } from '@/screens/LogsScreen';
// after <Stack.Screen name="Settings" .../>:
<Stack.Screen name="Logs" component={LogsScreen} options={{ title: 'Registros' }} />
```

### 7.3 `src/components/AppHeader.tsx` (MODIFIED — Dev) — 2 changes
- `HeaderNavTarget` (line 22): add `'Logs'`:
  ```ts
  export type HeaderNavTarget = 'Home' | 'Devices' | 'TelemetryAdvanced' | 'Settings' | 'Logs';
  ```
- `HEADER_MENU_ITEMS` (line 32-37): add as the last link (before logout, which is rendered separately):
  ```ts
  { key: 'Logs', label: 'Registros', placeholder: false },
  ```
  Final order: Home, Dispositivos, Telemetría avanzada, Ajustes, **Registros** (5 items, none placeholder).

> **§35 — PRE-EXISTING TEST THAT BREAKS:** `src/components/AppHeader.test.tsx` line 73 asserts `expect(HEADER_MENU_ITEMS).toHaveLength(4)`. **AppHeader.test.tsx MODIFIED** (Tests): change to `toHaveLength(5)`; the data-driven items/notes test adapts itself (Registros is not a placeholder); add a case cloning the one for "Telemetría avanzada": press `header-menu-item-Logs` → `onNavigate('Logs')` + menu closed. The header comment "4 links" becomes stale → update to "5 links".

### 7.4 `src/screens/HomeScreen.tsx` (MODIFIED — Dev) — wire nav to Logs
`handleNavigate` (line 49-54): add `if (target === 'Logs') navigation?.navigate('Logs');`.

> **§35 — TEST TO EXTEND:** `src/screens/HomeScreen.test.tsx` **MODIFIED** (Tests): add a case (clone of the "Ajustes" one, line 165-173): press `header-menu-trigger` → `header-menu-item-Logs` → `navigation.navigate('Logs')`. Keeps everything previous.

### 7.5 `src/screens/SettingsScreen.tsx` (MODIFIED — Dev) — wire nav to Logs
`handleNavigate` (line 100-104): add `if (target === 'Logs') navigation?.navigate('Logs');`. `SettingsScreen.test.tsx` is **NOT modified** (it does not assert nav exhaustiveness; an extra branch is inert for its cases). *(TelemetryAdvancedScreen does not render AppHeader → no change.)*

---

## 8. Configuration / dependency changes

- **Zero new dependencies.** `Share` is a core `react-native` API (already present); `expo-sqlite` is already there. `expo-file-system`/`expo-sharing`/logging library are not added.
- **`jest.config.js` — NO CHANGES.** `logger.ts`, `log_repository.ts`, `log_view.ts`, `LogsScreen.tsx` are all covered by their tests → they are NOT excluded from `collectCoverageFrom`. There are no new verbatim ports.
- `tsconfig.json`: no changes (`resolveJsonModule`/`strict` already present).
- `packages/backend/src` is **not touched**.

---

## 9. File-by-file plan (Dev / Tests disjoint)

### 9.1 Production (Dev)
| File | Action |
|---|---|
| `src/services/log_repository.ts` | NEW (§2) |
| `src/lib/logger.ts` | NEW (§1) |
| `src/lib/log_view.ts` | NEW (§5) |
| `src/screens/LogsScreen.tsx` | NEW (§6) |
| `src/db/schema.ts` | MODIFIED (+app_logs, §4.1) |
| `src/db/database.ts` | MODIFIED (+2 DDL in initConnectionTables, §4.2 — WITHOUT logger) |
| `src/services/widget_repository.ts` | MODIFIED (console.warn→logWarn, §3.1) |
| `src/hooks/useSensorHistory.ts` | MODIFIED (console.warn→logWarn, §3.2) |
| `src/services/connection_session.ts` | MODIFIED (logInfo/logError, §3.3) |
| `src/hooks/useConnection.ts` | MODIFIED (logInfo/logWarn/logError, §3.4) |
| `src/services/ble_scanner.ts` | MODIFIED (logInfo/logError, §3.5) |
| `src/navigation/types.ts` | MODIFIED (+Logs, §7.1) |
| `src/navigation/RootNavigator.tsx` | MODIFIED (+Stack.Screen Logs, §7.2) |
| `src/components/AppHeader.tsx` | MODIFIED (+item Registros + HeaderNavTarget, §7.3) |
| `src/screens/HomeScreen.tsx` | MODIFIED (handleNavigate → Logs, §7.4) |
| `src/screens/SettingsScreen.tsx` | MODIFIED (handleNavigate → Logs, §7.5) |

### 9.2 Tests (Tests)
| File | Action | Covers |
|---|---|---|
| `src/services/log_repository.test.ts` | NEW | AC1 (insert) + AC3 (purge) |
| `src/lib/logger.test.ts` | NEW | AC1 (boundary) + AC2 (no-throw) |
| `src/lib/log_view.test.ts` | NEW | AC5 (pure filter) + share format |
| `src/screens/LogsScreen.test.tsx` | NEW | AC5 (integration) + AC7 (Share) |
| `src/services/connection_session.test.ts` | MODIFIED | +logger mock + AC4 |
| `src/hooks/useConnection.test.ts` | MODIFIED | +logger mock + AC4 |
| `src/services/ble_scanner.test.ts` | MODIFIED | +logger mock + AC4 |
| `src/db/database.test.ts` | MODIFIED | 5→7 DDL (§4.2) |
| `src/components/AppHeader.test.tsx` | MODIFIED | 4→5 items + press Logs → onNavigate('Logs') (AC6) |
| `src/screens/HomeScreen.test.tsx` | MODIFIED | navigate('Logs') (AC6) |

**Standard logger mock** (to add at the top of `connection_session.test.ts`, `useConnection.test.ts`, `ble_scanner.test.ts`) — mandatory per §0:
```ts
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(),
}));
// for AC4, import the mocked fns and assert, e.g.:
import { logInfo, logError } from '@/lib/logger';
// ...after exercising success: expect(logInfo).toHaveBeenCalledWith('connection_session', 'session established', expect.any(Object));
// ...after forcing the failure:  expect(logError).toHaveBeenCalledWith('connection_session', expect.stringContaining('failed'), expect.any(Object));
```
AC4 asserts the **logger call with the correct tag+level**, NOT the exact message text (use `stringContaining`/`expect.any` except for the tag). The previous assertions of each test are kept intact.

**Dev↔Tests disjunction:** Dev writes ONLY production `src/**`; Tests ONLY `*.test.ts(x)`. No file in both columns.

---

## 10. Risks + what is NOT touched

1. **Logger safety in tests (§0)** — the real `execAsync` without a mock hangs and leaks a `TypeError` that contaminates later tests. Mitigated: (a) the 3 tests of instrumented modules without an `expo-sqlite` mock mock `@/lib/logger`; (b) `database.ts` does not import the logger (no cycle); (c) the logger is fire-and-forget with `.catch()` and an outer `try`. **Verified empirically**, not assumed.
2. **Polling flood (§3, scope decision)** — `sensor_reader`/`useLiveReadings`/`device_repository` are NOT instrumented; AC4 satisfied by the 3 discrete-event subsystems. Docs marks AC4 with the note.
3. **AC9 (manual)** — "after using the app on a real device, the screen shows the events with coherent timestamps" — **manual verification by the user**, not closed with headless tests. Stays `[ ]` with a note.
4. **`app_logs` with no FK to vehicle/session** — it is a flat cross-cutting log, on purpose (OCP: a new tag does not touch `logger.ts`/`log_repository.ts`).

**NOT touched:** `packages/backend/src`, `jest.config.js`, `package.json`, `tsconfig.json`. No dependency is added.

---

## 11. Verified worked example (AC3 — purgeOld) — computed, not estimated

`LOG_RETENTION_MS = 3 * 24 * 60 * 60 * 1000`. Computation: `24*60*60 = 86_400` s/day; `*1000 = 86_400_000` ms/day; `*3 = 259_200_000` ms. ✓
With `now = 1_000_000_000_000`:
- cutoff = `1_000_000_000_000 − 259_200_000 = 999_740_800_000`. (Subtraction: `…000_000 − …200_000` over the last 9 digits: `000_000_000 − 259_200_000 = -259_200_000` → borrow 1 from the `1_000` of the billions: `1_000_000_000_000 → 999_740_800_000`.) ✓
- 1st DELETE param `[999_740_800_000]`: a row with `timestamp = 999_740_799_999` (< cutoff) is deleted; with `timestamp = 999_740_800_000` (== cutoff) it is **not** deleted (strict WHERE `<`). ✓
- 2nd DELETE param `[5000]`: with 5001 rows present, `id NOT IN (… ORDER BY id DESC LIMIT 5000)` keeps the 5000 highest ids and deletes 1 (the lowest id). With ≤5000 rows, it deletes 0. ✓

These are the exact oracles that `log_repository.test.ts` transcribes.
