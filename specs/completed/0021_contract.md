# SPEC 0021: Architecture Contract (Settings: real PID/DID discovery · endpoint + UI)

Tier **M (upper limit)**. **Backend** (new HTTP endpoint that exposes SPEC 0017's
`CodeDiscoveryService` for the first time) **+ Frontend** (real `#ajustes` section, replaces the
`Math.random`/`setTimeout` simulation of `ajustes.html`).

**Zero new engine.** The backend reuses `CodeDiscoveryService.discover()` (already bound in
`di_container.ts`, `TYPES.CodeDiscoveryService`) as is; the endpoint only starts it in the
background and accumulates progress in in-memory state of the **route module** (closure), NOT
in the service. The frontend reuses `createPoller()` (0014), the lazy mount/dispose pattern of
`app.js:syncTelemetryAdvanced` (0020) and the `ApiError`/`request()` pattern of `api_client.js`.

Transport model: **asynchronous start (202) + status polling (GET)**. NOT SSE/WebSocket.

---

## 0. Scope reconciliation: READ FIRST (findings the SPEC does not detail)

### 0.1 FR4 (topnav) is already half done
`index.html:121` ALREADY has `<a href="#ajustes" role="menuitem">Ajustes</a>` (profile dropdown
link, ported in 0018). **It is NOT touched.** Only missing: (a) add `'ajustes'` to
`SECTIONS` in `app.js`; (b) add `<section id="ajustes" class="view">` to the DOM; (c) wire
`syncSettings` lazy mount/dispose. It is the EXACT clone of what 0020 did for
`telemetry-advanced` (which is already in the tree and serves as a literal template).

### 0.2 Different identifier spaces: numeric DID (backend) vs. textual DID (catalog)
`DiscoveredCode` uses `kind:'DID'|'PID'` + `id` in **raw hex** (`'0093'` DID, `'0C'` PID). The
frontend's `sensor_catalog.js` uses **textual** DIDs (`'IDE00193'`). The real bridge is in
`did_codec.ts:defaultDidMap()`:
- `IDE00193 → Buffer[0x00,0x93]` → hex DID `'0093'`
- `IDE00201 → Buffer[0x00,0x01]` → hex DID `'0001'`
- `IDE00202` has **no** numeric DID (it is not scanned by range; it is a bitfield).

Therefore FR7 ("real name if the DID is one of the 3 mapped") is implemented with a small
`hex → textual DID` map in `settings.js` that **mirrors** `defaultDidMap()` (same "DRIFT
RISK" pattern already used in `sensor_catalog.js`). Only 2 DIDs have a resolvable real name; the rest
(unmapped DIDs and all PIDs) → `'Específico del fabricante'` / unit `'—'`.

### 0.3 Frame-by-frame progress does NOT exist over HTTP (FR6, explicit decision)
`CodeDiscoveryService` only exposes `onProgress: (p:DidScanProgress)=>void` with
`{scanned,total,aggregate frequency}`. The UI log shows **aggregated progress**
(`scanned/total/found`), NOT every TX/RX like the design. It is a **deliberate
reduction in fidelity** (FR6), not an omission.

### 0.4 `onProgress` is only fed by the DID scanner
`code_discovery_service.ts:buildDidOpts` passes `onProgress` only to
`didScanner.scanRange`. The PID scan emits no progress. So `total` = size of the DID
range (`end-start+1`), and the progress `found` is the DID one; the authoritative **final** `found`
is taken from `report.stats.supported` on completion. Acceptable (FR6).

### 0.5 Module state: avoid contamination between successive scans
The in-memory state must capture **one object per run** and mutate that object from the
`.then/.catch` callbacks, not a reassigned module variable; otherwise the callback of an old run
would overwrite the state of a new run. See §1.2 (captured `run` pattern). This is what
guarantees (a) a clean reset between scans and (b) that a rejection does NOT leave `running:true` stuck.

---

# BACKEND

## 1. `packages/backend/src/api/routes/discovery.ts` (NEW: Dev)

### 1.1 Factory signature + injection (DIP, identical to `createSensorsRouter`)
```ts
import { Router, Request, Response } from 'express';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { DiscoveryReportProps } from '@/core/value_objects/discovery_report';
// Undecorated module: safe to import the container itself (like sensors.ts/devices.ts).
import { container, TYPES } from '@/di_container';

/** Default vehicle of this app (Seat Ibiza 6F, reference vehicle). FR1. */
const DEFAULT_VEHICLE_ID = 'ibiza-6f';

/**
 * Snapshot exposed by GET /api/discovery/status (FR2/FR3). `report` is the
 * serialized form (report.toJSON()) or null; `error` is the message if discover() rejected.
 */
interface DiscoverySnapshot {
  running: boolean;
  scanned: number;
  total: number;
  found: number;
  report: DiscoveryReportProps | null;
  error: string | null;
}

export function createDiscoveryRouter(
  discoveryService: CodeDiscoveryService = container.get<CodeDiscoveryService>(
    TYPES.CodeDiscoveryService
  )
): Router { … }
```
- The default param is resolved **at call time** (not at import) → tests inject their own
  `CodeDiscoveryService` (mock scanners + temp repo) and NEVER touch the container/hardware.
  `createApp()` (main.ts) calls it without an arg → it resolves the real service, but **constructing** the
  service does not access hardware (same as `createSensorsRouter()` already does today).

### 1.2 In-memory state (closure of the route module, NOT in the service)
Inside `createDiscoveryRouter`:
```ts
const idle = (): DiscoverySnapshot => ({
  running: false, scanned: 0, total: 0, found: 0, report: null, error: null,
});
let state: DiscoverySnapshot = idle();   // "published" = what GET /status returns
let runSeq = 0;
```

### 1.3 `POST /api/discovery/start` (FR1)
- If `state.running === true` → **`409`** with the **exact** body `{ error: 'discovery already running' }`.
- Otherwise: creates its own `run` object, **publishes** it (`state = run`), responds **`202`** with
  `{ runId }` **immediately** (no `await` of `discover()`), and starts `discover()` in the
  background with callbacks that mutate `run` (not `state`):
```ts
router.post('/api/discovery/start', (_req: Request, res: Response) => {
  if (state.running) {
    return res.status(409).json({ error: 'discovery already running' });
  }
  const run: DiscoverySnapshot = idle();
  run.running = true;
  state = run;                                  // publishes the new run
  const runId = `run-${Date.now()}-${++runSeq}`;
  discoveryService
    .discover({
      vehicleId: DEFAULT_VEHICLE_ID,
      onProgress: (p: DidScanProgress) => {
        run.scanned = p.scanned; run.total = p.total; run.found = p.found;
      },
    })
    .then((report) => {
      run.report = report.toJSON();
      run.found = report.stats.supported;       // authoritative final found (§0.4)
      run.running = false;
    })
    .catch((err: unknown) => {
      run.error = err instanceof Error ? err.message : String(err);
      run.running = false;                       // FR3/AC3: never left stuck on running:true
    });
  return res.status(202).json({ runId });
});
```
- **Anti-contamination key (§0.5):** `.then/.catch` mutate `run` (captured), NOT `state`. If
  a new `start` arrives, `state` is reassigned to another object; the old run's callback keeps
  mutating its own no-longer-published object → no cross-write. The 409 guard looks at `state.running`.
- **Do not use `next(error)`**: `discover()` runs outside the request/response cycle; its rejection
  is caught in `.catch` and reflected in the snapshot, not in the error middleware.

### 1.4 `GET /api/discovery/status` (FR2/FR3)
```ts
router.get('/api/discovery/status', (_req: Request, res: Response) => {
  res.status(200).json(state);   // EXACT shape of DiscoverySnapshot
});
```
Always `200`. Never 409/503. Exact JSON shape:
```jsonc
{
  "running": false,
  "scanned": 128, "total": 256, "found": 3,
  "report": { "vehicleId": "ibiza-6f", "ecuAddress": "7E0",
              "codes": [ /* DiscoveredCodeProps[] */ ],
              "stats": { "scanned": 130, "supported": 3, "locked": 0, "inconclusive": 5 } }
      /* or null while running / before finishing */,
  "error": null   /* or the message string if discover() rejected */
}
```
`report` = `report.toJSON()` (`DiscoveryReportProps`); the frontend reads `report.codes`
(`DiscoveredCodeProps[]`: `{kind,id,ecuAddress,status,payloadLength?,sampleBytes?,nrc?}`).

## 2. `packages/backend/src/main.ts` (MODIFIED: Dev)
- Import: `import { createDiscoveryRouter } from '@/api/routes/discovery';`
- Register next to the other routers in `createApp()`, BEFORE `errorHandlerMiddleware`:
```ts
app.use(createSensorsRouter());
app.use(createDiscoveryRouter());   // ← new
app.use(errorHandlerMiddleware);
```

## 3. `packages/backend/tests/integration/discovery_endpoint.test.ts` (NEW: Tests)

Supertest pattern identical to `sensors_replay.test.ts` / `devices_connect_transport_endpoint.test.ts`:
build a **real** `CodeDiscoveryService` with **mock** scanners (exact pattern of
`code_discovery_service.test.ts`: `scanSupportedPids: jest.fn()`, `scanRange: jest.fn()`) and a
`FileCodeCatalogRepository` pointed at a **temp dir** (`fs.mkdtempSync`), injected via
`createDiscoveryRouter(service)`. Do NOT use the container.

App helper:
```ts
function buildApp(service: CodeDiscoveryService): Express {
  const app = express();
  app.use(express.json());
  app.use(createDiscoveryRouter(service));
  app.use(errorHandlerMiddleware);
  return app;
}
```
Wait helper (asynchronous start → poll until `running:false`, bounded):
```ts
async function waitDone(app: Express, tries = 50): Promise<any> {
  for (let i = 0; i < tries; i++) {
    const r = await request(app).get('/api/discovery/status');
    if (!r.body.running) return r.body;
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error('discovery did not finish');
}
```

- **AC1 (202 + report):** service with a `scanRange` mock that resolves
  `[DiscoveredCode.create({kind:'DID',id:'0093',ecuAddress:'7E0',status:'SUPPORTED',payloadLength:1,sampleBytes:[0x18]})]`
  and `scanSupportedPids` `[]` (or `[0x0c]`). `POST /start` → `202`, body has `runId` (string).
  Then `waitDone` → `running:false`, `report` non-null, `report.codes` contains the DID `'0093'`
  with `status:'SUPPORTED'`, `found >= 1`.
- **AC2 (409 without interrupting):** to keep the run "in progress", inject a `scanRange` mock
  that returns a **deferred promise** (deferred controlled by the test):
  ```ts
  let release!: () => void;
  const gate = new Promise<DiscoveredCode[]>((r) => { release = () => r([didCode]); });
  const scanRange = jest.fn().mockReturnValue(gate);
  ```
  `POST /start` → `202`. Second `POST /start` **while** the first is still running → `409` with
  `{ error: 'discovery already running' }`. Check that the first scan was NOT interrupted:
  `release()`, then `waitDone` → `running:false` with `report` present. `scanRange` called
  **only once** (the 409 did not launch a second `discover`).
- **AC3 (rejection → running:false + error):** `scanRange` mock that `mockRejectedValue(new Error('conector caído'))`
  (or `scanSupportedPids` that rejects). `POST /start` → `202`; `waitDone` → `running:false`,
  `error === 'conector caído'`, `report:null`. And a later `POST /start` gives `202` again
  (it did not get stuck).

> Tests note: using `delayMs:0` does not apply here (the scanners are mocked; the real pacing does not
> run). Determinism comes from the mock (immediate resolution in AC1/AC3, deferred in AC2).

---

# FRONTEND

## 4. `packages/backend/public/js/api_client.js` (MODIFIED: Dev)

Add at the end, following the style of `readSensor`/`connectDeviceTransport` (they use the internal
`request()` helper; `request` already throws `ApiError` on `!res.ok` and parses JSON on 2xx):
```js
/**
 * @typedef {Object} DiscoveryStartDTO
 * @property {string} runId
 */

/**
 * @typedef {Object} DiscoveredCodeDTO
 * @property {'PID'|'DID'} kind
 * @property {string} id                 - uppercase hex, without 0x (e.g. '0093', '0C')
 * @property {string} ecuAddress
 * @property {'SUPPORTED'|'NOT_SUPPORTED'|'LOCKED'|'NEGATIVE'|'INCONCLUSIVE'} status
 * @property {number} [payloadLength]
 * @property {number[]} [sampleBytes]
 * @property {number} [nrc]
 */

/**
 * @typedef {Object} DiscoveryReportDTO
 * @property {string} vehicleId
 * @property {string} ecuAddress
 * @property {DiscoveredCodeDTO[]} codes
 * @property {{scanned:number,supported:number,locked:number,inconclusive:number}} stats
 */

/**
 * @typedef {Object} DiscoveryStatusDTO
 * @property {boolean} running
 * @property {number} scanned
 * @property {number} total
 * @property {number} found
 * @property {DiscoveryReportDTO|null} report
 * @property {string|null} error
 */

/**
 * POST /api/discovery/start → 202 { runId }. Starts a background scan.
 * 409 (one already running) THROWS ApiError with .status === 409 (no special case:
 * the caller decides, e.g. start polling anyway). See mountSettings.
 * @returns {Promise<DiscoveryStartDTO>}
 */
export function startDiscovery() {
  return request('/api/discovery/start', { method: 'POST' });
}

/**
 * GET /api/discovery/status → 200 DiscoveryStatusDTO. Always 200 (never 409/503).
 * @returns {Promise<DiscoveryStatusDTO>}
 */
export function getDiscoveryStatus() {
  return request('/api/discovery/status');
}
```
**409 decision (answer to the SPEC's question):** `startDiscovery()` does **NOT** special-case
the 409; it lets `request()` throw `ApiError` (`.status===409`), uniform with the
rest of the client. The policy ("one is already running → poll anyway, it is not a fatal error") lives
in the view (`mountSettings`), not in the transport.

### api_client tests (MODIFIED: Tests, in `web_api_client.test.ts`)
Add without touching the existing cases (same `ok(status,body)` helper):
- `startDiscovery()` with `ok(202,{runId:'run-1'})` → resolves `{runId:'run-1'}`; `fetch`
  called with `'/api/discovery/start'` and `objectContaining({method:'POST'})`.
- `startDiscovery()` with `ok(409,{error:'discovery already running'})` → **rejects** with
  `ApiError`, `.status===409`, `.message==='discovery already running'`.
- `getDiscoveryStatus()` with `ok(200,{running:false,scanned:0,total:0,found:0,report:null,error:null})`
  → resolves that object; `fetch` called with `'/api/discovery/status'`.

## 5. `packages/backend/public/index.html` (MODIFIED: Dev)

Add, as the last `.view` inside `<main class="app-main">` (after `#telemetry-advanced`,
line ~209). The static DOM (ids/classes below are **contract**; `mountSettings` queries them):
```html
<section id="ajustes" class="view" data-section="ajustes" hidden>
  <div class="adv-header">
    <h1>Ajustes</h1>
    <p class="adv-sub">Descubrimiento real de PIDs/DIDs de la centralita OBD-II.</p>
  </div>

  <section class="discovery-panel">
    <div class="discovery-head">
      <div>
        <h2>Descubrimiento de PIDs/DIDs</h2>
        <p class="discovery-intro">
          Envía peticiones reales a la centralita (Modo 01 + rango de DIDs UDS) y
          lista qué códigos responden. El progreso se muestra agregado.
        </p>
      </div>
      <div class="discovery-controls">
        <button type="button" class="btn primary" id="discovery-start">Iniciar descubrimiento</button>
        <button type="button" class="btn" id="discovery-copy" hidden>Copiar listado (JSON)</button>
      </div>
    </div>

    <div class="discovery-progress" id="discovery-progress" hidden>
      <div class="progress-track"><span class="progress-fill" id="discovery-progress-fill"></span></div>
      <span class="progress-label mono" id="discovery-progress-label">0 / 0</span>
    </div>

    <div class="discovery-grid">
      <div class="discovery-log-wrap">
        <div class="discovery-log-head"><span>Log de progreso</span></div>
        <div class="discovery-log" id="discovery-log" role="log" aria-live="polite"></div>
      </div>
      <div class="discovery-table-wrap">
        <div class="discovery-log-head"><span>Códigos descubiertos</span></div>
        <div class="table-scroll">
          <table class="pid-table">
            <thead><tr><th>Código</th><th>Nombre</th><th>Unidad</th><th>Estado</th></tr></thead>
            <tbody id="discovery-results-body"></tbody>
          </table>
        </div>
      </div>
    </div>
  </section>
</section>
```
- `class="view"` MANDATORY (`showSection` iterates `.view`).
- Do **NOT** add `<script src=".../settings.js">`: it is imported by `app.js` dynamically (lazy).
- Do **NOT** port the design's `<div class="toast">` nor profile dropdown (they already exist in the SPA).
- `mountSettings` fills `#discovery-log` and `#discovery-results-body`; it clears them in `dispose`.

## 6. `packages/backend/public/js/app.js` (MODIFIED: Dev)

EXACT clone of the already present `telemetry-advanced` block (which serves as a literal template):
1. `SECTIONS`: `const SECTIONS = ['home', 'devices', 'dashboard', 'telemetry-advanced', 'ajustes'];`
2. Next to `telemetryAdvHandle`:
```js
/** @type {import('./views/settings.js').SettingsHandle|null} */
let settingsHandle = null;
/** Guards the async import/mount window against re-entrant double-mounts. */
let settingsMounting = false;

/**
 * Lazy-mount the settings/discovery view when its section is active; dispose on
 * leave (poller/listeners freed). Never lets an exception blank the SPA.
 * @param {string} activeId
 * @returns {Promise<void>}
 */
async function syncSettings(activeId) {
  if (activeId !== 'ajustes') {
    settingsHandle?.dispose();
    settingsHandle = null;
    return;
  }
  if (settingsHandle || settingsMounting) return;
  const root = document.getElementById('ajustes');
  if (!root) return;
  settingsMounting = true;
  try {
    const { mountSettings } = await import('./views/settings.js');
    settingsHandle = mountSettings(root);
  } catch {
    settingsHandle = null;
  } finally {
    settingsMounting = false;
  }
}
```
3. Wire in the TWO existing places (next to `syncTelemetryAdvanced`):
   - `hashchange` handler: add `syncSettings(active);`
   - `DOMContentLoaded` handler: add `syncSettings(currentSection());`

## 7. `packages/backend/public/js/views/settings.js` (NEW: Dev)

**Pure** render (unit-test AC4) + a copy helper (AC6) + the **IO wiring** `mountSettings`
(manual-verify + 1 lifecycle test AC5). WITHOUT auto-init `window.addEventListener` (mounted by
`app.js`). Helper `el(tag,cls,text)` copied from `telemetry_advanced.js`.

Imports:
```js
import * as api from '../api_client.js';
import { getSensor } from '../sensor_catalog.js';
```

### 7.1 Constants / exact oracles (Tests)
```js
/** EXACT labels of the status badge (FR7). Tests oracle. */
export const STATUS_LABELS = Object.freeze({
  SUPPORTED: 'Soportado',
  NOT_SUPPORTED: 'No soportado',
  LOCKED: 'Bloqueado',
  NEGATIVE: 'Negativo',
  INCONCLUSIVE: 'Inconcluso',
});

/** EXACT text when the code has no real name in the catalog (FR7). */
export const UNKNOWN_CODE_NAME = 'Específico del fabricante';
/** EXACT unit when there is no real name (FR7). */
export const UNKNOWN_CODE_UNIT = '—';

/**
 * Map hex(DID)→textual catalog DID. MIRROR of did_codec.ts:defaultDidMap().
 * DRIFT RISK: hand-maintained; if the backend codec changes, update here.
 * IDE00202 has no numeric DID (bitfield, not scanned by range).
 */
const DID_HEX_TO_CATALOG = Object.freeze({ '0093': 'IDE00193', '0001': 'IDE00201' });
```

### 7.2 Name/unit/code resolution (FR7): PURE
```js
/**
 * Display name of a discovered code. DID mapped in the catalog → its real
 * name; otherwise UNKNOWN_CODE_NAME. (FR7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeName(code) {
  const catId = code.kind === 'DID' ? DID_HEX_TO_CATALOG[code.id] : undefined;
  const entry = catId ? getSensor(catId) : undefined;
  return entry ? entry.name : UNKNOWN_CODE_NAME;
}

/**
 * Unit to display; '—' if the code has no real name. (FR7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeUnit(code) {
  const catId = code.kind === 'DID' ? DID_HEX_TO_CATALOG[code.id] : undefined;
  const entry = catId ? getSensor(catId) : undefined;
  return entry ? entry.unit : UNKNOWN_CODE_UNIT;
}

/**
 * Code label: PID → 'XXh'; DID → hex as is. (FR7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function formatCodeId(code) {
  return code.kind === 'PID' ? `${code.id}h` : code.id;
}
```
**AC4 oracles (Tests):**
- `codeName({kind:'DID',id:'0093',status:'SUPPORTED',...})` === `'Presión Refrigerante HVAC'`;
  `codeUnit(...)` === `'bar'`; `formatCodeId(...)` === `'0093'`.
- `codeName({kind:'DID',id:'00FF',status:'NOT_SUPPORTED',...})` === `'Específico del fabricante'`;
  `codeUnit(...)` === `'—'`.
- `codeName({kind:'PID',id:'0C',status:'SUPPORTED',...})` === `'Específico del fabricante'`;
  `formatCodeId(...)` === `'0Ch'`.

### 7.3 Results row/table (FR7 · AC4): PURE
```js
/**
 * One <tr> row of the results table: code · name · unit · status badge.
 * @param {api.DiscoveredCodeDTO} code
 * @returns {HTMLTableRowElement}
 */
export function renderResultRow(code) {
  const tr = /** @type {HTMLTableRowElement} */ (el('tr', 'pid-row'));
  tr.dataset.kind = code.kind;
  tr.dataset.id = code.id;
  tr.append(
    el('td', 'pid-code', formatCodeId(code)),
    el('td', 'pid-name', codeName(code)),
    el('td', 'pid-unit', codeUnit(code)),
  );
  const st = el('td', 'pid-status');
  const badge = el('span', `pid-badge status-${code.status.toLowerCase()}`,
    STATUS_LABELS[code.status] ?? code.status);
  st.appendChild(badge);
  tr.appendChild(st);
  return tr;
}

/**
 * Table body: one row per code in array order. No filtering (FR7:
 * "populated from report.codes"). Returns a new <tbody> with the contract id.
 * @param {ReadonlyArray<api.DiscoveredCodeDTO>} codes
 * @returns {HTMLTableSectionElement}
 */
export function renderResultsBody(codes) {
  const body = /** @type {HTMLTableSectionElement} */ (document.createElement('tbody'));
  body.id = 'discovery-results-body';
  for (const code of codes) body.appendChild(renderResultRow(code));
  return body;
}
```
**AC4 oracle (Tests):** with a sample `report.codes` of 3 codes (DID `0093` SUPPORTED,
DID `00FF` NOT_SUPPORTED, PID `0C` SUPPORTED):
- `renderResultsBody(codes).querySelectorAll('tr').length === 3`.
- row `0093`: `.pid-code`==='0093', `.pid-name`==='Presión Refrigerante HVAC',
  `.pid-unit`==='bar', `.pid-badge` class `status-supported` text 'Soportado'.
- row `00FF`: `.pid-name`==='Específico del fabricante', `.pid-unit`==='—',
  `.pid-badge` class `status-not-supported` text 'No soportado'.
- row `0C` (PID): `.pid-code`==='0Ch', `.pid-name`==='Específico del fabricante'.

### 7.4 Progress + log line (FR5/FR6): PURE
```js
/**
 * Progress percentage (0–100). total<=0 → 0. Clamped to 100. (FR5)
 * @param {number} scanned @param {number} total
 * @returns {number}
 */
export function progressPercent(scanned, total) {
  if (!(total > 0)) return 0;
  return Math.min(100, (scanned / total) * 100);
}

/**
 * Aggregated log line of a snapshot (FR6, NOT frame by frame).
 * running → 'Escaneados N/T · F encontrados'; finished → '✓ ...'; error → '✗ ...'.
 * @param {api.DiscoveryStatusDTO} snap
 * @returns {string}
 */
export function statusLogLine(snap) {
  if (snap.error) return `✗ Error: ${snap.error}`;
  if (!snap.running && snap.report) {
    return `✓ Descubrimiento completo — ${snap.found} soportados de ${snap.total || snap.report.stats.scanned} códigos`;
  }
  return `Escaneados ${snap.scanned}/${snap.total} · ${snap.found} encontrados`;
}
```
**Oracles (Tests):** `progressPercent(0,0)===0`; `progressPercent(128,256)===50`;
`progressPercent(300,256)===100`. `statusLogLine({running:true,scanned:10,total:256,found:2,report:null,error:null})`
=== `'Escaneados 10/256 · 2 encontrados'`. `statusLogLine({running:false,error:'x',...})`
starts with `'✗ Error:'`.

### 7.5 Copy list (FR8 · AC6)
```js
/**
 * Copies report.codes (indented JSON) to the clipboard via navigator.clipboard.
 * Safe no-op if the clipboard is not available. (FR8/AC6)
 * @param {api.DiscoveryReportDTO} report
 * @returns {Promise<void>}
 */
export function copyReport(report) {
  const json = JSON.stringify(report.codes, null, 2);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(json);
  }
  return Promise.resolve();
}
```
**AC6 oracle (Tests):** mock `navigator.clipboard = { writeText: jest.fn().mockResolvedValue() }`;
`await copyReport({ codes:[{kind:'DID',id:'0093',...}], ... })`; assert
`writeText` called with `JSON.stringify(report.codes, null, 2)` (exact string).

### 7.6 IO wiring: `mountSettings` (FR5 · AC5 · manual-verify + 1 lifecycle test)
```js
/**
 * @typedef {Object} SettingsHandle
 * @property {() => void} dispose - stops the poller, removes listeners, cleans up. Idempotent.
 */

/**
 * Mounts the settings/discovery view in `root` (#ajustes): start button +
 * copy + progress bar + aggregated log + live results table. IO.
 * Injectable deps for headless test.
 * @param {HTMLElement} root
 * @param {{ startDiscovery?: typeof api.startDiscovery,
 *          getDiscoveryStatus?: typeof api.getDiscoveryStatus,
 *          intervalMs?: number }} [deps]
 * @returns {SettingsHandle}
 */
export function mountSettings(root, deps = {}) { … }
```
**EXACT behavior (Dev):**
- `const start = deps.startDiscovery || api.startDiscovery;`
  `const getStatus = deps.getDiscoveryStatus || api.getDiscoveryStatus;`
- Refs by id inside `root` / `document`: `#discovery-start`, `#discovery-copy`,
  `#discovery-progress`(+`-fill`,`-label`), `#discovery-log`, `#discovery-results-body`.
- State in the closure: `let lastReport = null; let disposed = false;`
- **Single poller:** `const poller = createPoller({ intervalMs: deps.intervalMs ?? 1000, onTick })`.
  `onTick` (async): `const snap = await getStatus();` → `applySnapshot(snap)`. If `getStatus`
  rejects, swallow (the loop survives, `createPoller` pattern).
- **`applySnapshot(snap)`:**
  - `progressEl.hidden = false;` fill `.style.width = progressPercent(snap.scanned, snap.total) + '%'`;
    label `= \`${snap.scanned} / ${snap.total}\``.
  - append a `<p class="discovery-log-line">` with `statusLogLine(snap)` to `#discovery-log`
    (and `log.scrollTop = log.scrollHeight`).
  - if `snap.report`: `lastReport = snap.report;`
    `resultsBody.replaceWith(renderResultsBody(snap.report.codes))` **or** `resultsBody
    .replaceChildren(...renderResultsBody(snap.report.codes).childNodes)` (keep the id);
    `copyBtn.hidden = false`.
  - **if `snap.running === false` → `poller.stop()`** and `startBtn.disabled = false`,
    `startBtn.textContent = 'Volver a escanear'`. (AC5: the polling stops by itself.)
- **Start button (`onStartClick`, async):**
  - `startBtn.disabled = true; startBtn.textContent = 'Escaneando…'; copyBtn.hidden = true;`
    clear log/table; `progressEl.hidden = false;`
  - `try { await start(); } catch (e) { if (!(e && e.status === 409)) { /* re-enable button + error log */ startBtn.disabled = false; return; } }`
    (409 = one is already running → keep going and poll anyway; §4.)
  - `poller.start();`
- **Copy button (`onCopyClick`):** `if (lastReport) copyReport(lastReport);`
- **Listeners** (keep refs to remove them in dispose): `startBtn` click → `onStartClick`;
  `copyBtn` click → `onCopyClick`.
- **`dispose()` (idempotent, `disposed` flag):** `poller.stop();` remove both listeners;
  `logEl.replaceChildren(); resultsBody.replaceChildren();`. It does NOT delete the static DOM of the
  section (it lives in index.html, reused on re-mount).

**AC5 oracle (lifecycle test, headless, fake timers):**
```js
jest.useFakeTimers();
const start = jest.fn().mockResolvedValue({ runId: 'run-1' });
const running = { running:true, scanned:10, total:256, found:1, report:null, error:null };
const done = { running:false, scanned:256, total:256, found:3,
               report:{ vehicleId:'ibiza-6f', ecuAddress:'7E0', codes:[/*…*/],
                        stats:{scanned:256,supported:3,locked:0,inconclusive:0} }, error:null };
const getStatus = jest.fn()
  .mockResolvedValueOnce(running)
  .mockResolvedValue(done);
// root = <section id="ajustes"> with the static DOM of §5 in jsdom
const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });
root.querySelector('#discovery-start').click();
await Promise.resolve();                    // lets start() resolve
jest.advanceTimersByTime(1000); await flushMicrotasks();  // tick 1 → running:true
jest.advanceTimersByTime(1000); await flushMicrotasks();  // tick 2 → running:false → poller.stop()
const callsAfterStop = getStatus.mock.calls.length;
jest.advanceTimersByTime(5000); await flushMicrotasks();  // must not keep polling
expect(getStatus.mock.calls.length).toBe(callsAfterStop);   // AC5: polling stopped
expect(root.querySelector('#discovery-results-body').querySelectorAll('tr').length).toBe(done.report.codes.length);
expect(() => handle.dispose()).not.toThrow();               // idempotent
handle.dispose();                                           // 2nd time no-op
```
(`flushMicrotasks` = `await new Promise(res=>setImmediate(res))` or similar, to drain the
`getStatus`/`onTick` promises between fake timer ticks.)

## 8. `packages/backend/public/css/app.css` (MODIFIED: Dev)

Port **verbatim** from `docs/design/Diseño-UI-telemetría-OBD/css/settings.css` (design values
already verified), adapting only the selectors to the ids/classes of §5. Port:
`.discovery-panel`, `.discovery-head`, `.discovery-intro`, `.discovery-controls`,
`.discovery-progress`(+`.progress-track`/`.progress-fill`/`.progress-label`), `.discovery-grid`,
`.discovery-log-wrap`/`.discovery-log-head`/`.discovery-log`/`.log-line`, `.discovery-table-wrap`/
`.table-scroll`/`.pid-table`/`.pid-code`/`.pid-unit`/`.pid-badge`(+`status-*` variants),
responsive `@media` (no horizontal scroll, NFR). `.adv-header`/`.adv-sub` ALREADY exist (0020), so do not
re-port. `.btn`/`.btn.primary`/`.mono` ALREADY exist (0018). Reuse `--accent`/tokens from 0018.
- Do not port the design's `<div class="toast">`/toast `css` (out of scope; the copy
  shows no toast: visual feedback can be omitted or an existing style reused if trivial).

---

## 9. Files to create/modify (owner): two Tests/Dev pairs IN PARALLEL

Backend and frontend are **totally disjoint file sets with no import dependency**
(the frontend does not import the backend; the `api_client` contract is fixed by this document).
Recommended: **two Tests/Dev pairs in parallel** (one backend, one frontend), each against
this contract. Within each pair, Tests writes ONLY in `tests/`, Dev ONLY in `src/`/`public/`.

### Backend (Pair A)
| File | Action | Owner |
|---|---|---|
| `packages/backend/src/api/routes/discovery.ts` | NEW: router `POST /start` (202/409) + `GET /status`; state in closure (§1) | Dev |
| `packages/backend/src/main.ts` | MODIFIED: `app.use(createDiscoveryRouter())` (§2) | Dev |
| `packages/backend/tests/integration/discovery_endpoint.test.ts` | NEW: AC1/AC2/AC3 (supertest + mock scanners + temp repo) (§3) | Tests |

### Frontend (Pair B)
| File | Action | Owner |
|---|---|---|
| `packages/backend/public/js/api_client.js` | MODIFIED: `startDiscovery()`/`getDiscoveryStatus()` + typedefs (§4) | Dev |
| `packages/backend/public/index.html` | MODIFIED: `<section id="ajustes" class="view">` (§5) | Dev |
| `packages/backend/public/js/app.js` | MODIFIED: `SECTIONS`+='ajustes'; `syncSettings` lazy (§6) | Dev |
| `packages/backend/public/js/views/settings.js` | NEW: pure functions (name/row/table/progress/log) + `copyReport` + `mountSettings` (§7) | Dev |
| `packages/backend/public/css/app.css` | MODIFIED: port `.discovery-*`/`.pid-*` from settings.css (§8) | Dev |
| `packages/backend/tests/unit/web_settings_render.test.ts` | NEW: AC4 (`codeName`/`codeUnit`/`formatCodeId`/`renderResultsBody`/`progressPercent`/`statusLogLine`) + AC6 (`copyReport`) (§7.2–7.5) | Tests |
| `packages/backend/tests/unit/web_settings_lifecycle.test.ts` | NEW: AC5 (`mountSettings` starts/stops poller; idempotent dispose) (§7.6) | Tests |
| `packages/backend/tests/unit/web_api_client.test.ts` | MODIFIED: 3 `startDiscovery`/`getDiscoveryStatus` cases (§4), without touching the existing ones | Tests |

**Test infra (do not touch):** integration runs in the jest node project (supertest, `@/`);
web unit runs in the jest `web` project (jsdom, `tsconfig.jest-web.json`, imports
`../../public/js/...`). Run by direct path (Windows):
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent` and
`... --selectProjects <node> ...`. `settings.js` has NO auto-init → safe to import in jsdom.
These must stay green: `web_api_client.test.ts` (previous cases), `web_telemetry_advanced_*`,
`web_home_render`, and the existing integration suites (`sensors_replay`, `health_endpoint`,
`web_shell_static`).

---

## 10. Tests ↔ Dev split (exact contracts = green on the first try)

Tests writes against THIS contract (not against green code); Dev implements EXACTLY this
shape. Contract that Tests takes for granted:
- **Backend:** EXACT 409 body `{ error: 'discovery already running' }`; 202 with `{ runId }`
  (string); EXACT shape of `DiscoverySnapshot` in GET `/status`; `report` = `report.toJSON()`;
  `error` string on rejection, `running:false` after finishing/failing; `vehicleId` = `'ibiza-6f'`.
- **Frontend:** export names (`STATUS_LABELS`, `UNKNOWN_CODE_NAME`, `UNKNOWN_CODE_UNIT`,
  `codeName`, `codeUnit`, `formatCodeId`, `renderResultRow`, `renderResultsBody`,
  `progressPercent`, `statusLogLine`, `copyReport`, `mountSettings`, `SettingsHandle`); EXACT
  texts of `STATUS_LABELS`/`UNKNOWN_CODE_NAME`/`UNKNOWN_CODE_UNIT`; EXACT DOM classes/ids
  (`#discovery-start`, `#discovery-copy`, `#discovery-progress(-fill/-label)`, `#discovery-log`,
  `#discovery-results-body`, `.pid-row`, `.pid-code`, `.pid-name`, `.pid-unit`,
  `.pid-badge status-<status>`); signatures of `copyReport(report)` and
  `mountSettings(root,{startDiscovery,getDiscoveryStatus,intervalMs})`; API functions
  `startDiscovery()`/`getDiscoveryStatus()` with the URLs/methods of §4.
- Value oracles computed by structure/formula (not hand-made examples) → no risk of a
  wrongly computed oracle (LESSONS §14). The only hand-maintained map (`DID_HEX_TO_CATALOG`) is a
  verified copy of `defaultDidMap()`: 2 entries, marked DRIFT RISK.

---

## 11. FR/AC → where it is verified

| Req | Verification |
|---|---|
| FR1 (POST /start 202/409, background) | `discovery_endpoint.test.ts` AC1/AC2 (integration) |
| FR2 (GET /status snapshot) | `discovery_endpoint.test.ts` AC1 (JSON shape) |
| FR3 / AC3 (rejection → running:false + error) | `discovery_endpoint.test.ts` AC3 |
| FR4 (SECTIONS + section + sync) | `app.js`+`index.html` (manual-verify navigating to `#ajustes`); mount covered by lifecycle |
| FR5 / AC5 (poll + stops when finished) | `web_settings_lifecycle.test.ts` (fake timers) |
| FR6 (aggregated log) | `statusLogLine` (unit) + manual visual verification |
| FR7 / AC4 (table + real name) | `codeName`/`codeUnit`/`renderResultsBody` (unit) |
| FR8 / AC6 (copy JSON) | `copyReport` with `navigator.clipboard` mock (unit) |
| NFR (does not block event loop; responsive) | immediate 202 = by design (background); responsive = **manual user verification** |

ACs that are NOT closed headless (mark as **manual user verification** when moving to
completed/): appearance/responsive (CSS NFR) and the real `#ajustes` navigation (FR4 mount/dispose in
a browser; the lifecycle test covers the mount headless).

---

## 12. Risks + mitigation (trivial cost)

1. **State stuck on `running:true` after a rejection (FR3)**: mitigated by the `.catch` that
   always sets `run.running=false` (§1.3); AC3 verifies it.
2. **Contamination between successive scans**: mitigated by capturing the `run` object in the
   `.then/.catch` closure instead of the module variable `state` (§0.5/§1.3). Cost: 0
   (it is the way of writing it).
3. **Asynchronous start → flaky test**: mitigated with the `waitDone` helper (bounded polling of the
   status endpoint) instead of a fixed `sleep` (§3). AC2 uses a **deferred** promise controlled
   by the test to keep the run "in progress" deterministically (no real timing).
4. **`startDiscovery` 409 treated as a fatal error in the UI**: mitigated: the view distinguishes
   `e.status===409` and keeps polling instead of aborting (§7.6). The transport does NOT special-case
   (uniform). Cost: 1 `if`.
5. **Poller that does not stop (leak)**: `applySnapshot` calls `poller.stop()` as soon as
   `running===false`; `dispose` also stops it and is idempotent (`disposed` flag). AC5
   verifies it. Review must target the correctness of `onTick`/`applySnapshot`/`dispose` (manual-verify
   IO wiring, LESSONS §12).
6. **DID identifier mismatch (§0.2)**: solved with `DID_HEX_TO_CATALOG` (mirror of
   `defaultDidMap`, 2 entries, DRIFT RISK marked). It introduces no frontend→backend dependency.
7. **`settings.js` auto-init**: it must NOT have `window.addEventListener('DOMContentLoaded')`; it is
   mounted lazily by `app.js` (§6). If it were added, it would mount in non-active sections and with side effects
   on import in jsdom.
8. **Double mount on rapid hashchange**: `settingsMounting` guard + `if (settingsHandle) return`
   (clone of `syncTelemetryAdvanced`); idempotent `dispose` → safe re-entry.

**No circular import:** `discovery.ts` → `{code_discovery_service, uds_did_scanner(types),
discovery_report(types), di_container}` (all already imported by other routes; `di_container` is an
undecorated module, safe). `settings.js` → `{api_client, sensor_catalog}` (single direction);
`app.js` imports `settings.js` only via dynamic import (no static cycle).
