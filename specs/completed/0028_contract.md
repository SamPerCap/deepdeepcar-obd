# SPEC 0028 — Architecture Contract (On-device Settings screen + PID/DID discovery, Phase 4)

Mobile Phase 4. A single stretch: port `CodeDiscoveryService` + its scanners to `packages/mobile/src`, persist the discovered catalog in SQLite, and a `SettingsScreen` screen that orchestrates discovery over the already unified BLE+UDS session (SPEC 0026).

Tests and Dev work **in parallel on disjoint files** (co-located `*.test.ts(x)` vs. `src/`) against the exact contracts of this document — green-on-the-first-try. Conventions confirmed against the real code (not assumed):

- **Co-located tests**: `jest.config.js` → `roots:['<rootDir>/src']`, `testMatch:['**/*.test.tsx','**/*.test.ts']`. There is NO `tests/unit/`.
- Alias `@/*` → `packages/mobile/src/*`, `@shared/*` → `packages/shared/src/*`. Copying from the backend keeping the relative layout resolves the `@/core/...` / `@/infrastructure/...` without touching imports (SPEC 0024/0026 pattern).
- `preset:'jest-expo'`, global `coverageThreshold` 80%. `expo-sqlite` is **NOT** auto-mocked: each test that touches persistence mocks `expo-sqlite` with the EXACT pattern of `src/services/widget_repository.test.ts` (DDL auto-success + result queue).
- `SQLite.SQLResultSet.rows._array` is the row shape (confirmed in `device_repository.ts`/`widget_repository.ts`). `rowsAffected` available.
- Mobile **does NOT use Inversify**: SPEC 0024 already established the "de-decorate" pattern (remove `@injectable`/`@inject`/`@unmanaged`, flat constructor) in `uds_handler.ts` and `elm327_device_connector.ts`. The scanners and the service are ported with that same transformation.
- `VgateStack = { connector: Elm327DeviceConnector; handler: UDSHandler }` (SPEC 0024). `handler.readDataByIdentifier(did)` returns `Buffer`; `connector.send(Buffer)` returns `Buffer`. Both consumed by the ported scanners.
- `device_store.activeSession: VgateStack | null` (SPEC 0026) already exists with selector `useDeviceStore(s => s.activeSession)`.

---

## 0. SCANNER PORTABILITY FINDING (the SPEC's risk point)

Verified by grep of `fs`/`path`/`os`/`process`/`require` in the three source files:

| Backend file | Node-only imports | Portable | Exact adaptation |
|---|---|---|---|
| `infrastructure/obd_pid_scanner.ts` | `inversify`, `@/di_types` | Yes | Remove `@injectable()`, `@inject(TYPES.DeviceConnector)`, imports of `inversify`/`di_types`. Flat constructor `constructor(private readonly connector: IDeviceConnector)`. Method intact. |
| `infrastructure/uds_did_scanner.ts` | `inversify`, `@/di_types` | Yes | Same: remove decorators/`di_types`. Flat constructor `constructor(private readonly protocol: IProtocolHandler)`. Methods intact. |
| `application/services/code_discovery_service.ts` | `inversify`, `@/di_types`, `@/config` | Yes (with 1 extraction) | Remove decorators/`di_types`. Flat constructor with 3 params. **`@/config` is NOT copied** (it drags `winston` + `process.env`, node-only): `DiscoveryOptions`/`DEFAULT_DISCOVERY_OPTIONS` are extracted to a new module `@/config/discovery_options` (see §2). |

**No scanner uses `fs`/`path`/`os`/`process`.** Their only node-only dependencies are the Inversify decorators — exactly the same obstacle that SPEC 0024 resolved by de-decorating `UDSHandler`. **Conclusion: portable, with the same already proven mechanical transformation.**

### Documented hardware gap (does NOT block the deterministic delivery — closes AC9, which is manual)
`UdsDidScanner.scanRange` calls `protocol.readDataByIdentifier('IDE0000'..'IDE00FF')`. The live `UDSHandler` is built with `new MapDidCodec(defaultDidMap())` (`vgate_stack.ts`), which **only maps 3 DIDs** (IDE00193/201/202). For any unmapped DID, `readDataByIdentifier` throws `UnknownDidError` **before reaching the bus**, and the scanner does NOT classify it (it propagates it) → `discover()` would reject against real hardware. It is the SAME gap that the backend scanner's own comment documents ("Real-hardware gap deferred to RF-HW: needs a numeric-passthrough codec"). **Bounded impact:** the deterministic portion (AC1/AC3, mocked scanners) is correct; **AC9 (manual, hardware) is deferred** until a numeric-passthrough codec is added — out of scope for this SPEC, consistent with "Scope reconciliation". It is documented, not resolved here.

---

## 1. Value objects and interfaces ported VERBATIM (Dev — byte-identical copy)

All already validated against mobile's `parse_error.ts`, which **already contains** `InvalidDiscoveredCodeError` (lines 29-36) — do not re-copy. Mobile's `uds_error.ts` already exposes `UDSNegativeResponseError` with `.errorCode`; `timeout_error.ts` already has `TimeoutError`. Copy without changes:

| Destination (mobile) | Origin (backend) | Note |
|---|---|---|
| `src/core/value_objects/discovered_code.ts` | same | verbatim. Imports `InvalidDiscoveredCodeError` from `@/core/exceptions/parse_error` (already exists). |
| `src/core/value_objects/discovery_report.ts` | same | verbatim. |
| `src/core/interfaces/obd_pid_scanner.ts` | same | verbatim. `IObdPidScanner.scanSupportedPids(signal?)`. |
| `src/core/interfaces/uds_did_scanner.ts` | same | verbatim. Exports `DidScanProgress`, `DidScanOptions`, `IUdsDidScanner`. |
| `src/core/interfaces/code_catalog_repository.ts` | same | verbatim. `ICodeCatalogRepository { save(report); load(vehicleId, ecuAddress) }`. |

**Exact contracts** (so Tests can write oracles without opening the backend):

```ts
// discovered_code.ts
export type CodeKind = 'PID' | 'DID';
export type CodeStatus = 'SUPPORTED' | 'NOT_SUPPORTED' | 'LOCKED' | 'NEGATIVE' | 'INCONCLUSIVE';
export interface DiscoveredCodeProps {
  kind: CodeKind; id: string;            // uppercase hex without 0x: '0C' (PID), '0093' (DID)
  ecuAddress: string; status: CodeStatus;
  payloadLength?: number;                // ONLY if status==='SUPPORTED'
  sampleBytes?: number[];                // ONLY if status==='SUPPORTED', length===payloadLength
  nrc?: number;                          // ONLY if status==='NEGATIVE'|'LOCKED', 0-255
}
class DiscoveredCode {
  static create(props: DiscoveredCodeProps): DiscoveredCode;  // validates coherence; throws InvalidDiscoveredCodeError
  get kind/id/ecuAddress/status/payloadLength/sampleBytes/nrc;
  identityKey(): string;                 // `${kind}:${ecuAddress}:${id}`
  equals(other): boolean; toJSON(): DiscoveredCodeProps; static fromJSON(raw): DiscoveredCode;
}
// discovery_report.ts
export interface DiscoveryStats { scanned; supported; locked; inconclusive: number; }
class DiscoveryReport {
  static create(vehicleId: string, ecuAddress: string, codes: DiscoveredCode[]): DiscoveryReport;  // stats DERIVED
  get vehicleId/ecuAddress/codes(readonly DiscoveredCode[])/stats; toJSON(); static fromJSON(raw);
}
```

**Coherence rules of `DiscoveredCode.create` (Tests respects them when building fixtures and when reconstructing in the repo):**
- `SUPPORTED` → REQUIRES `payloadLength:number>=0` **and** `sampleBytes:number[]` with `length===payloadLength`. Forbids `nrc`.
- `NEGATIVE` / `LOCKED` → REQUIRES an integer `nrc` 0-255. Forbids `payloadLength`/`sampleBytes`.
- `NOT_SUPPORTED` / `INCONCLUSIVE` → forbids `payloadLength`, `sampleBytes` and `nrc` (all `undefined`).

Coverage: `!src/core/value_objects/**`, `!src/core/interfaces/**`, `!src/core/exceptions/**` are already excluded in `jest.config.js` → these files do NOT need their own test (covered in backend).

---

## 2. `src/config/discovery_options.ts` (NEW — Dev) — portable extraction

Replaces the service's `@/config` import (which in the backend drags `winston`). Literal copy of the two declarations of `packages/backend/src/config.ts` (lines 49-60), nothing else:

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

## 3. Ported scanners (Dev — de-decorated)

### 3.1 `src/infrastructure/obd_pid_scanner.ts` (NEW)
Copy of the backend with these EXACT changes and nothing else:
- Delete `import { inject, injectable } from 'inversify';` and `import { TYPES } from '@/di_types';`.
- Delete the `@injectable()` line.
- Constructor: `constructor(private readonly connector: IDeviceConnector) {}` (remove `@inject(TYPES.DeviceConnector)`).
- Keep imports of `IDeviceConnector`, `IObdPidScanner`, `ProtocolError` (all exist in mobile). Byte-identical bodies.

Public signature: `class ObdPidScanner implements IObdPidScanner { constructor(connector: IDeviceConnector); scanSupportedPids(signal?: AbortSignal): Promise<number[]> }`.

### 3.2 `src/infrastructure/uds_did_scanner.ts` (NEW)
Same de-decoration changes. Constructor: `constructor(private readonly protocol: IProtocolHandler) {}`. Imports of `IProtocolHandler`, `IUdsDidScanner`+types, `DiscoveredCode`, `UDSNegativeResponseError`, `TimeoutError` — all exist in mobile. Identical bodies (including the `sleep` function).

Public signature: `class UdsDidScanner implements IUdsDidScanner { constructor(protocol: IProtocolHandler); scanRange(start, end, opts: DidScanOptions): Promise<DiscoveredCode[]> }`.

**NRC classification (verifiable oracle for Tests, read from the source):**
- success → `SUPPORTED`, `payloadLength=buf.length`, `sampleBytes=[...buf]`.
- `UDSNegativeResponseError` with `errorCode===0x31` → `NOT_SUPPORTED`.
- `errorCode===0x33` → `LOCKED`, `nrc=0x33`.
- other `errorCode` → `NEGATIVE`, `nrc=errorCode`.
- `TimeoutError` → `INCONCLUSIVE`.
- any other error (e.g. `UnknownDidError`) → **propagates** (does not classify).

Coverage: **exclude both scanners** in `jest.config.js` (§11) — they are ports already 100% covered in the backend, re-testing them would break the 80% gate (same criterion as the ODX chain in SPEC 0026 §4.4).

---

## 4. `src/application/services/code_discovery_service.ts` (NEW — Dev, de-decorated, COVERED by test)

De-decorate + change the options import. EXACT changes over the backend copy:
- Delete `import { inject, injectable } from 'inversify';` and `import { TYPES } from '@/di_types';`.
- Change `import { DiscoveryOptions, DEFAULT_DISCOVERY_OPTIONS } from '@/config';` → `from '@/config/discovery_options';`.
- Delete `@injectable()`.
- Flat constructor (remove the 3 `@inject(...)`):
```ts
constructor(
  private readonly pidScanner: IObdPidScanner,
  private readonly didScanner: IUdsDidScanner,
  private readonly repository: ICodeCatalogRepository
) {}
```
- Everything else (methods `discover`/`scanPids`/`buildDidOpts`/`merge`/`pickWinner`, the `STATUS_PRIORITY` table, `DEFAULT_ECU_ADDRESS='7E0'`, `DiscoverInput`) byte-identical.

Binding public signature:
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

**Merge priority (STATUS_PRIORITY, from the source — do NOT recompute by hand):** `SUPPORTED=4 > LOCKED=3 > NEGATIVE=2 > NOT_SUPPORTED=1 > INCONCLUSIVE=0`. `pickWinner`: `fresh` wins if `PRIORITY[fresh] >= PRIORITY[existing]` (tie → fresh). Merge by `identityKey()`; the `previous` catalog (from `repository.load`) is seeded first, then overwritten with the fresh ones according to priority. It **never degrades** a previous `SUPPORTED` to a lower fresh state.

### 4.1 Service test (`code_discovery_service.test.ts`, NEW — Tests) → AC1
Mocks the 3 interfaces with plain objects (not Inversify). Minimum cases:
- `discover({vehicleId:'v1'})` with `pidScanner.scanSupportedPids → [0x0C]`, `didScanner.scanRange → [DiscoveredCode DID 0093 SUPPORTED]`, `repository.load → null` → `report.codes` contains PID `0C` + DID `0093`; `repository.save` called once with the report.
- **Non-degrading merge:** `repository.load` returns a previous report with DID `0093` `SUPPORTED`; `didScanner.scanRange` returns the same `0093` `INCONCLUSIVE` → the merged one keeps `SUPPORTED` (oracle: `PRIORITY[INCONCLUSIVE]=0 < PRIORITY[SUPPORTED]=4`).
- **Onprogress pass-through:** the `onProgress` passed to `discover` is forwarded inside `buildDidOpts` to `scanRange` (assert that `scanRange` received `opts.onProgress === theCallback`).
- `includePidScan:false` in options → `pidScanner.scanSupportedPids` NOT called.

---

## 5. Catalog persistence — `discovered_codes` (FR2)

### 5.1 `src/db/schema.ts` (MODIFIED — Dev) — add at the end, without touching the existing content

> **JUSTIFIED DEVIATION vs. the SPEC's literal column list** (`code, name nullable, status, last_seen_at`): those 4 columns are **not enough** to rebuild a valid `DiscoveredCode` in `load()` — `DiscoveredCode.create` REQUIRES `payloadLength`+`sampleBytes` for `SUPPORTED` and `nrc` for `NEGATIVE`/`LOCKED`, and `ICodeCatalogRepository.load` must return a `DiscoveryReport` whose codes pass that validation (AC2 = faithful round-trip). Therefore the table persists **all** identity+coherence fields. **`name` is NOT stored**: it is presentation data that FR6 derives at render time by cross-referencing the `code` with `SENSOR_CATALOG` (§7) — storing it would duplicate it and it could become stale. This is a contract fidelity correction, not a scope change.

```ts
/** SPEC 0028: catalog of discovered codes per vehicle/ECU. Natural key (vehicle_id, ecu_address, kind, id) = identityKey. */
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
`sample_bytes` = JSON.stringify of `number[]` (or NULL). `payload_length`/`nrc` = INTEGER or NULL.

### 5.2 `src/db/database.ts` (MODIFIED — Dev) — extend `initConnectionTables`
Add the 2 new DDLs at the end of `initConnectionTables` (idempotent):
```ts
await execAsync(CREATE_DISCOVERED_CODES_TABLE_SQL);
await execAsync(CREATE_DISCOVERED_CODES_INDEX_SQL);
```
Add both names to the import from `@/db/schema`. Nothing else changes (the 3 DDLs from 0026 are kept).

### 5.3 `src/services/discovery_repository.ts` (NEW — Dev) — implements `ICodeCatalogRepository`

Same `execAsync`/`initConnectionTables`/`rows._array` pattern as `widget_repository.ts`. Exports functions **and** a singleton object `discoveryRepository` that groups them as `ICodeCatalogRepository`:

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

/** Persists the full report for (vehicleId, ecuAddress): DELETE of the pair + INSERT per code. Throws on SQL failure. */
export async function saveDiscoveryReport(report: DiscoveryReport): Promise<void>;

/** Re-reads the persisted catalog; null if there are no rows for the pair or on SQL error (resilient, loadPinnedWidgets pattern). */
export async function loadDiscoveryReport(vehicleId: string, ecuAddress: string): Promise<DiscoveryReport | null>;

/** Singleton ICodeCatalogRepository that the CodeDiscoveryService receives by injection. */
export const discoveryRepository: ICodeCatalogRepository = {
  save: saveDiscoveryReport,
  load: loadDiscoveryReport,
};
```

**Exact SQL:**
- `saveDiscoveryReport(report)`:
  1. `await initConnectionTables();`
  2. `DELETE FROM discovered_codes WHERE vehicle_id = ? AND ecu_address = ?` params `[report.vehicleId, report.ecuAddress]`.
  3. For each `code` of `report.codes`, with `p = code.toJSON()` and `now = Date.now()`:
     ```sql
     INSERT INTO discovered_codes
       (vehicle_id, ecu_address, kind, id, status, payload_length, sample_bytes, nrc, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ```
     params `[report.vehicleId, report.ecuAddress, p.kind, p.id, p.status,
       p.payloadLength ?? null, p.sampleBytes ? JSON.stringify(p.sampleBytes) : null, p.nrc ?? null, now]`.
  - SQL failure → **propagates** (does not swallow): the screen catches it and shows an error. (Unlike `widget_repository`, which swallows; here catalog persistence is the purpose of the screen.)
- `loadDiscoveryReport(vehicleId, ecuAddress)`:
  1. `try { await initConnectionTables();`
  2. `SELECT kind, id, status, payload_length, sample_bytes, nrc FROM discovered_codes WHERE vehicle_id = ? AND ecu_address = ?` params `[vehicleId, ecuAddress]`.
  3. If `rows._array.length === 0` → `return null`.
  4. Map each row → `DiscoveredCode.create(rowToProps(row))`; `DiscoveryReport.create(vehicleId, ecuAddress, codes)`. `return report;`
  5. `} catch { return null; }` (resilient).
- `rowToProps(row: DiscoveredCodeRow): DiscoveredCodeProps` — **null → undefined** (critical: `create` forbids present fields for states that do not allow them):
  ```ts
  return {
    kind: row.kind as CodeKind, id: row.id, ecuAddress /* from scope */, status: row.status as CodeStatus,
    payloadLength: row.payload_length ?? undefined,
    sampleBytes: row.sample_bytes ? (JSON.parse(row.sample_bytes) as number[]) : undefined,
    nrc: row.nrc ?? undefined,
  };
  ```
  (ecuAddress is not in the SELECT row because it is already filtered by it; it is taken from the argument.)

### 5.4 Test (`discovery_repository.test.ts`, NEW — Tests) → AC2
Mock `expo-sqlite` with the pattern of `widget_repository.test.ts`. Cases:
- **SUPPORTED round-trip:** `save(report)` with a DID `0093` `SUPPORTED` payload `[0x01,0x02]` → verifies DELETE + 1 INSERT with expected params (including `sample_bytes==='[1,2]'`, `payload_length===2`, `nrc===null`).
- **Reconstruction:** `load('v1','7E0')` with `queueResult({rows:{_array:[{kind:'DID',id:'0093',status:'SUPPORTED',payload_length:2,sample_bytes:'[1,2]',nrc:null}]}})` → `report.codes[0]` is a `DiscoveredCode` with `status==='SUPPORTED'`, `sampleBytes` `[1,2]`. (Validates null→undefined: does not throw `InvalidDiscoveredCodeError`.)
- **Empty → null:** `load` with `_array:[]` → `null`.
- **NEGATIVE/LOCKED round-trip:** row `status:'LOCKED', nrc:51, payload_length:null, sample_bytes:null` → rebuilds `LOCKED` with `nrc===51` (verifies that null→undefined in payload/sample does not break coherence).
- SQL failure in `load` → `null` (resilient). SQL failure in `save` → **rejects** (propagates).

---

## 6. Discovery orchestrator — `src/services/discovery_runner.ts` (NEW — Dev)

Thin seam between the screen and the domain logic (SRP + testability). The screen does NOT build scanners by hand.

```ts
import { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { discoveryRepository } from '@/services/discovery_repository';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';

/** The app's single vehicle (single-vehicle app). Persistence key of the catalog. */
export const LOCAL_VEHICLE_ID = 'seat-ibiza-6f';

/** Builds the discovery stack over the live session and runs discover(). ≤20 lines. */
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

### 6.1 Test (`discovery_runner.test.ts`, NEW — Tests)
`jest.mock('@/application/services/code_discovery_service')`, `jest.mock('@/infrastructure/obd_pid_scanner')`, `jest.mock('@/infrastructure/uds_did_scanner')`, `jest.mock('@/services/discovery_repository', () => ({ discoveryRepository: {} }))`. Verifies that `runDiscovery(fakeSession, onProgress)` builds `CodeDiscoveryService` with instances of both scanners + the repo, and calls `discover` with `{ vehicleId: LOCAL_VEHICLE_ID, onProgress }`, returning its result. (Covers the file → it is not excluded from coverage.)

---

## 7. Code → sensor name cross-reference (FR6) — pure helper

`SENSOR_CATALOG` (`@/lib/sensor_catalog`) has DIDs with an `IDE` prefix (`'IDE00193'`). The discovered DID codes have a 4-hex `id` WITHOUT a prefix (`'0093'`). The cross-reference must normalize. **No new catalog is created**; a pure helper is added inside `SettingsScreen.tsx` (or `@/lib/discovered_code_view.ts` if Dev prefers to isolate it; isolating it is recommended for unit testing):

### 7.1 `src/lib/discovered_code_view.ts` (NEW — Dev) — pure presentation
```ts
import { SENSOR_CATALOG } from '@/lib/sensor_catalog';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';

/** Short code label for the list: PID → 'PID 0C'; DID → 'IDE0093'. */
export function codeLabel(code: DiscoveredCode): string {
  return code.kind === 'PID' ? `PID ${code.id}` : `IDE${code.id}`;
}

/** Sensor name if the DID matches SENSOR_CATALOG (cross-references prefix-less id with did 'IDE####'), otherwise undefined. */
export function sensorNameForCode(code: DiscoveredCode): string | undefined {
  if (code.kind !== 'DID') return undefined;
  const entry = SENSOR_CATALOG.find((s) => s.did === `IDE${code.id}` || s.did.endsWith(code.id));
  return entry?.name;
}

/** Human-readable text of the status chip (Spanish, for the UI). */
export const STATUS_LABELS: Record<CodeStatus, string> = {
  SUPPORTED: 'Soportado', LOCKED: 'Bloqueado', NEGATIVE: 'Negativo',
  NOT_SUPPORTED: 'No soportado', INCONCLUSIVE: 'Sin respuesta',
};
```

> **Cross-reference note (verify with hardware, AC9):** `SENSOR_CATALOG` uses DIDs `IDE00193`/`IDE00201`/`IDE00202` (5 digits after `IDE`), while the numeric scanner produces a 4-hex `id` (`0000`-`00FF`). The default range (`0x00`-`0xFF`) does **not** reach `0x193`/`0x201`/`0x202`, so in practice the cross-reference almost never hits with the current range — the `endsWith(code.id)` is best-effort. The name is decorative (FR6 says "if it is a known DID"); its absence breaks no deterministic AC. It is documented as hardware tuning.

### 7.2 Test (`discovered_code_view.test.ts`, NEW — Tests) → supports AC5
`codeLabel` for PID/DID; `sensorNameForCode` returns a name when the id matches a catalog DID and undefined otherwise; `STATUS_LABELS` covers the 5 states.

---

## 8. Clipboard (FR7) — `src/services/clipboard.ts` (NEW — Dev) + NEW DEPENDENCY

**Finding:** NO clipboard library is installed (`expo-clipboard` absent from `node_modules` and `package-lock.json`; `@react-native-clipboard/clipboard` absent). `react-native`'s `Clipboard` was **removed** in RN 0.72 (mobile's version) → not viable.

**Decision:** add `expo-clipboard` (compatible with Expo SDK 49 → `~4.3.1`) and isolate it behind a single-import-site wrapper, so the screen depends on `@/services/clipboard` (testable/mockable) and not directly on the lib:

```ts
// src/services/clipboard.ts
import * as Clipboard from 'expo-clipboard';
/** Copies text to the system clipboard. Single import point of expo-clipboard. */
export async function copyToClipboard(text: string): Promise<void> {
  await Clipboard.setStringAsync(text);
}
```

- `packages/mobile/package.json` → `dependencies`: add `"expo-clipboard": "~4.3.1"`. Dev runs `npx expo install expo-clipboard` (or `npm install expo-clipboard@~4.3.1`) at the root.
- **RISK TO FLAG TO THE ORCHESTRATOR (analogous to the scanners' one):** it is a **non-cached native module**; in the offline environment with documented admin blocks, the installation **may fail**. If it fails, FR7/AC6 are blocked but the rest of the SPEC (FR1-FR6, AC1-AC5, AC7-AC8) is independent and deliverable. Verify the installation BEFORE considering FR7 done.
- Coverage: exclude `!src/services/clipboard.ts` in `jest.config.js` (native library wrapper, not headless-testable without a mock of the native module).

### 8.1 Test (AC6) — covered from `SettingsScreen.test.tsx`
`jest.mock('@/services/clipboard', () => ({ copyToClipboard: jest.fn() }))`; when pressing `settings-copy-button` with a report present → `copyToClipboard` called with `JSON.stringify(report.toJSON())`.

---

## 9. `src/screens/SettingsScreen.tsx` (NEW — Dev) — pure presentation (FR3-FR7)

Revlink tokens from minute 0 (`@/theme/tokens`) — zero raw hex values (SPEC 0027 lesson). Optional `navigation` for mounting in tests (HomeScreen/DiagnosticProbeScreen pattern). Functions ≤20 lines.

```ts
export function SettingsScreen(props?: Partial<SettingsScreenProps>): React.JSX.Element;
```

**State / hooks:**
```ts
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const activeSession = useDeviceStore((s) => s.activeSession);
const [running, setRunning] = useState(false);
const [progress, setProgress] = useState<DidScanProgress | null>(null);
const [report, setReport] = useState<DiscoveryReport | null>(null);
const [error, setError] = useState<string | null>(null);
```
- **Mount (once, `startedRef`):** `loadDiscoveryReport(LOCAL_VEHICLE_ID, '7E0').then(r => { if (r) setReport(r); })` — hydrates a previous catalog (FR6). Never throws (resilient repo).
- **`handleDiscover` (guarded by `activeSession`):**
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

**Binding structure + testIDs** (per-screen kebab convention, same as `probe-*`):
- `<View testID="settings-screen" style={{flex:1, backgroundColor: colors.bg}}>` + `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />` (or own header; the stack already gives title/back — use `AppHeader` for consistency with Home).
- **Discover button:** `<Pressable testID="settings-discover-button" disabled={running || !activeSession} onPress={handleDiscover}>` with label `running ? 'Descubriendo…' : 'Iniciar descubrimiento'`. `disabled` style when `running || !activeSession` (`probe-button` pattern).
- **No connection:** if `!activeSession` → `<Text testID="settings-no-connection-note">Conecta un dispositivo primero</Text>` (FR5/AC4).
- **Progress (only if `running` and `progress`):** `<View testID="settings-progress"><Text testID="settings-progress-label">{`${progress.scanned}/${progress.total} · ${progress.found} encontrados`}</Text></View>` (bar optional).
- **Error (if `error`):** `<Text testID="settings-error">{error}</Text>`.
- **Results (if `report`):** `<View testID="settings-results-list">` → for each `code` of `report.codes`:
  - `<View testID={`settings-result-${code.kind}-${code.id}`}>`:
    - `<Text testID={`settings-result-${code.kind}-${code.id}-label`}>{codeLabel(code)}</Text>`
    - name if any: `{sensorNameForCode(code) && <Text testID={`settings-result-${code.kind}-${code.id}-name`}>{sensorNameForCode(code)}</Text>}`
    - chip: `<Text testID={`settings-result-${code.kind}-${code.id}-status`} style={statusChipStyle(code.status)}>{STATUS_LABELS[code.status]}</Text>`
- **Copy (if `report`):** `<Pressable testID="settings-copy-button" onPress={handleCopy}><Text>Copiar lista (JSON)</Text></Pressable>`.

`handleNavigate` (header menu): `if (target === 'Devices') navigation?.navigate('Devices'); if (target === 'TelemetryAdvanced') navigation?.navigate('TelemetryAdvanced'); if (target === 'Home') navigation?.navigate('Home');` (Settings → no-op, you are already in Settings).

### 9.1 Test (`SettingsScreen.test.tsx`, NEW — Tests) → AC3/AC4/AC5/AC6
Mocks: `jest.mock('@/services/discovery_runner')` (`runDiscovery` + `LOCAL_VEHICLE_ID`), `jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReport: jest.fn().mockResolvedValue(null) }))`, `jest.mock('@/services/clipboard')`. Reset of `device_store` in `beforeEach` (`activeSession`, `connectionStatus`).
- **AC4:** without `activeSession` (store `null`) → `settings-discover-button` disabled; `settings-no-connection-note` present; press does not call `runDiscovery`.
- **AC3:** set `activeSession` to a fake `{connector:{},handler:{}}` + `connectionStatus:'connected'`; `runDiscovery` mock that invokes its `onProgress({scanned:5,total:10,found:2})` and resolves a `DiscoveryReport.create('seat-ibiza-6f','7E0',[code])`. Press button → `runDiscovery` called with `(activeSession, fn)`; the button stays disabled while it runs (assertion on the in-flight state, e.g. `runDiscovery` with a pending promise); after resolving, `settings-results-list` present.
- **AC5:** the report contains a DID whose `id` matches `SENSOR_CATALOG` → the row shows `-name` with the name and `-status` with `STATUS_LABELS[status]`; a code with no match shows a chip but no `-name`. Verifies chips of at least 2 distinct states (e.g. SUPPORTED + LOCKED).
- **AC6:** with a report present, press `settings-copy-button` → `copyToClipboard` called with `JSON.stringify(report.toJSON())`.
- **FR6 hydration:** `loadDiscoveryReport` resolving a report on mount → `settings-results-list` appears without pressing the button (separate test with that mock).

---

## 10. Navigation + activation of the "Ajustes" link (FR3)

### 10.1 `src/navigation/types.ts` (MODIFIED — Dev)
Add the `Settings` route to `RootStackParamList` and the props type (same pattern as `TelemetryAdvanced`):
```ts
export type RootStackParamList = {
  Home: undefined; Dashboard: { sensor: SensorCatalogEntry };
  Devices: undefined; Diagnostic: undefined;
  TelemetryAdvanced: undefined;
  Settings: undefined;                          // NEW
};
export type SettingsScreenProps = NativeStackScreenProps<RootStackParamList, 'Settings'>;
```

### 10.2 `src/navigation/RootNavigator.tsx` (MODIFIED — Dev)
```ts
import { SettingsScreen } from '@/screens/SettingsScreen';
// ...after <Stack.Screen name="TelemetryAdvanced" .../>:
<Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Ajustes' }} />
```

### 10.3 `src/components/AppHeader.tsx` (MODIFIED — Dev) — a single change
Line 36 of `HEADER_MENU_ITEMS`: `{ key: 'Settings', label: 'Ajustes', placeholder: true }` → `placeholder: false`. No other change (`HeaderNavTarget` already includes `'Settings'`). After this NO item remains a placeholder.

### 10.4 `src/screens/HomeScreen.tsx` (MODIFIED — Dev) — wire navigation to Settings
In `handleNavigate` (line 49-53) add: `if (target === 'Settings') navigation?.navigate('Settings');`. Nothing else changes.

### 10.5 Navigation tests (Tests) → AC7
- **`AppHeader.test.tsx` (MODIFIED):** the data-driven test (lines 76-89) that asserted the `-note` of the placeholder items now finds none placeholder → adapts itself (all `-note` null), BUT the title/comment "Ajustes remains a placeholder" becomes **stale** and must be updated. Add a new case: press `header-menu-item-Settings` → `onNavigate('Settings')` called + menu closed (cloning the `TelemetryAdvanced` case, lines 102-108). Remove any assertion of `header-menu-item-Settings-note`.
- **`HomeScreen.test.tsx` (MODIFIED, minimal):** add a case: press `header-menu-trigger` → `header-menu-item-Settings` → `navigation.navigate` called with `'Settings'` (same pattern as the existing `Devices`/`TelemetryAdvanced` case). **Keeps** all previous assertions. The already existing `usePinnedWidgets`/`useLiveReadings` mocks in that file (SPEC 0026) are kept — no new mocks need to be added.

---

## 11. Configuration / dependency changes

- `packages/mobile/package.json` → `dependencies`: add `"expo-clipboard": "~4.3.1"` (§8, **offline installation risk to verify**). `zod` is already there (SPEC 0026). Dev runs `npx expo install expo-clipboard`.
- `packages/mobile/jest.config.js` → add to `collectCoverageFrom` (ports already covered in backend + native wrapper):
  ```js
  '!src/infrastructure/obd_pid_scanner.ts',
  '!src/infrastructure/uds_did_scanner.ts',
  '!src/services/clipboard.ts',
  ```
  (`code_discovery_service.ts`, `discovery_repository.ts`, `discovery_runner.ts`, `discovered_code_view.ts`, `config/discovery_options.ts`, `SettingsScreen.tsx` are **NOT** excluded → covered by their tests.)
- `tsconfig.json`: `resolveJsonModule`/`esModuleInterop` already present (SPEC 0026) — do not touch.
- `packages/backend/src` (read/copy only) and `packages/backend/public` are **not touched**.

---

## 12. File-by-file plan (Dev / Tests disjoint)

### 12.1 Production (Dev)
| File | Action |
|---|---|
| `src/core/value_objects/discovered_code.ts` | NEW (verbatim copy) |
| `src/core/value_objects/discovery_report.ts` | NEW (verbatim copy) |
| `src/core/interfaces/obd_pid_scanner.ts` | NEW (verbatim) |
| `src/core/interfaces/uds_did_scanner.ts` | NEW (verbatim) |
| `src/core/interfaces/code_catalog_repository.ts` | NEW (verbatim) |
| `src/config/discovery_options.ts` | NEW (config extraction, §2) |
| `src/infrastructure/obd_pid_scanner.ts` | NEW (ported de-decorated, §3.1) |
| `src/infrastructure/uds_did_scanner.ts` | NEW (ported de-decorated, §3.2) |
| `src/application/services/code_discovery_service.ts` | NEW (ported de-decorated, §4) |
| `src/db/schema.ts` | MODIFIED (+discovered_codes table, §5.1) |
| `src/db/database.ts` | MODIFIED (+2 DDL in initConnectionTables, §5.2) |
| `src/services/discovery_repository.ts` | NEW (§5.3) |
| `src/services/discovery_runner.ts` | NEW (§6) |
| `src/lib/discovered_code_view.ts` | NEW (§7.1) |
| `src/services/clipboard.ts` | NEW (§8) |
| `src/screens/SettingsScreen.tsx` | NEW (§9) |
| `src/navigation/types.ts` | MODIFIED (+Settings, §10.1) |
| `src/navigation/RootNavigator.tsx` | MODIFIED (+Stack.Screen Settings, §10.2) |
| `src/components/AppHeader.tsx` | MODIFIED (Settings placeholder→false, §10.3) |
| `src/screens/HomeScreen.tsx` | MODIFIED (handleNavigate → Settings, §10.4) |
| `packages/mobile/package.json` | MODIFIED (+expo-clipboard, §11) |
| `packages/mobile/jest.config.js` | MODIFIED (3 coverage exclusions, §11) |

### 12.2 Tests (Tests)
| File | Action | Covers |
|---|---|---|
| `src/application/services/code_discovery_service.test.ts` | NEW | AC1 (merge + onProgress + includePidScan) |
| `src/services/discovery_repository.test.ts` | NEW | AC2 (SQLite round-trip) |
| `src/services/discovery_runner.test.ts` | NEW | runner wiring |
| `src/lib/discovered_code_view.test.ts` | NEW | supports AC5 (label/name/status) |
| `src/screens/SettingsScreen.test.tsx` | NEW | AC3/AC4/AC5/AC6 + FR6 hydration |
| `src/components/AppHeader.test.tsx` | MODIFIED | AC7 (Settings no longer placeholder; press → onNavigate('Settings')) |
| `src/screens/HomeScreen.test.tsx` | MODIFIED | AC7 (navigate('Settings')) + keeps everything previous |

**Dev↔Tests disjunction:** Dev writes ONLY production `src/**` + config; Tests writes ONLY `*.test.ts(x)`. No file in both columns. The ported `discovered_code.ts`/`discovery_report.ts`/interfaces carry no test in mobile (excluded from coverage, covered in backend).

---

## 13. Risks + what is NOT touched

1. **Offline installation of `expo-clipboard`** (§8) — non-cached native module; may fail in the environment with admin blocks. Mitigation: isolated behind `@/services/clipboard`; FR7/AC6 are the only dependent part; the rest is deliverable without it. **Verify the installation before considering FR7 done.**
2. **DID scan against real hardware** (§0) — `MapDidCodec(defaultDidMap())` only maps 3 DIDs → `UnknownDidError` for unmapped DIDs in the range 0x00-0xFF. **AC9 (manual) deferred** until a numeric-passthrough codec (same gap the backend documents). Does not affect AC1/AC3 (mocked scanners).
3. **`discovered_codes` columns** (§5.1) — justified deviation vs. the SPEC's literal list to achieve a faithful round-trip that passes the validation of `DiscoveredCode.create`. `name` is NOT persisted (derived at render, FR6).
4. **Cross-reference `IDE00193` (5-hex catalog) vs `0093` (4-hex scanner)** (§7) — the sensor name is best-effort/decorative; its absence breaks no deterministic AC.

**NOT touched (read/copy only):** `packages/backend/src`, `packages/backend/public`. Domain logic is **NOT modified**: the scanners and the service are ported (de-decorated), not rewritten.
