# SPEC 0021 — Contrato de Arquitectura (Ajustes: descubrimiento real de PIDs/DIDs · endpoint + UI)

Tier **M (límite superior)**. **Backend** (endpoint HTTP nuevo que expone por primera vez el
`CodeDiscoveryService` de SPEC 0017) **+ Frontend** (sección `#ajustes` real, sustituye la
simulación `Math.random`/`setTimeout` de `ajustes.html`).

**Cero motor nuevo.** El backend reutiliza `CodeDiscoveryService.discover()` (ya bindado en
`di_container.ts`, `TYPES.CodeDiscoveryService`) tal cual; el endpoint solo lo arranca en
background y acumula progreso en un estado en memoria del **módulo de la ruta** (closure), NO
en el servicio. El frontend reutiliza `createPoller()` (0014), el patrón lazy mount/dispose de
`app.js:syncTelemetryAdvanced` (0020) y el patrón `ApiError`/`request()` de `api_client.js`.

Modelo de transporte: **arranque asíncrono (202) + polling de estado (GET)**. NO SSE/WebSocket.

---

## 0. Reconciliación de alcance — LEER PRIMERO (hallazgos que la SPEC no detalla)

### 0.1 RF4 (topnav) ya está hecho a medias
`index.html:121` YA tiene `<a href="#ajustes" role="menuitem">Ajustes</a>` (enlace del
dropdown de perfil, portado en 0018). **NO se toca.** Falta solo: (a) añadir `'ajustes'` a
`SECTIONS` de `app.js`; (b) añadir `<section id="ajustes" class="view">` al DOM; (c) cablear
`syncSettings` lazy mount/dispose. Es el clon EXACTO de lo que 0020 hizo para
`telemetry-advanced` (que ya está en el árbol y sirve de plantilla literal).

### 0.2 Espacios de identificador distintos: DID numérico (backend) vs. DID textual (catálogo)
`DiscoveredCode` usa `kind:'DID'|'PID'` + `id` en **hex crudo** (`'0093'` DID, `'0C'` PID). El
`sensor_catalog.js` del front usa DIDs **textuales** (`'IDE00193'`). El puente real está en
`did_codec.ts:defaultDidMap()`:
- `IDE00193 → Buffer[0x00,0x93]` → hex DID `'0093'`
- `IDE00201 → Buffer[0x00,0x01]` → hex DID `'0001'`
- `IDE00202` **no** tiene DID numérico (no se escanea por rango; es bitfield).

Por tanto RF7 ("nombre real si el DID es de los 3 mapeados") se implementa con un pequeño mapa
`hex → DID textual` en `settings.js` que **espeja** `defaultDidMap()` (mismo patrón "DRIFT
RISK" ya usado en `sensor_catalog.js`). Solo hay 2 DIDs con nombre real resoluble; el resto
(DIDs no mapeados y todos los PIDs) → `'Específico del fabricante'` / unidad `'—'`.

### 0.3 El progreso trama-a-trama NO existe sobre HTTP (RF6, decisión explícita)
`CodeDiscoveryService` solo expone `onProgress: (p:DidScanProgress)=>void` con
`{scanned,total,frecuencia agregada}`. El log de la UI muestra **progreso agregado**
(`scanned/total/found`), NO cada TX/RX como el diseño. Es una **reducción de fidelidad
deliberada** (RF6), no una omisión.

### 0.4 `onProgress` solo lo alimenta el escáner de DIDs
`code_discovery_service.ts:buildDidOpts` pasa `onProgress` únicamente a
`didScanner.scanRange`. El escaneo de PIDs no emite progreso. Luego `total` = tamaño del rango
DID (`end-start+1`), y el `found` de progreso es el de DIDs; el `found` **final** autoritativo
se toma de `report.stats.supported` al completar. Aceptable (RF6).

### 0.5 Estado del módulo: evitar contaminación entre escaneos sucesivos
El estado en memoria debe capturar un **objeto por run** y mutar ese objeto desde los callbacks
`.then/.catch`, no una variable de módulo reasignada — si no, el callback de un run viejo
sobrescribiría el estado de un run nuevo. Ver §1.2 (patrón `run` capturado). Esto es lo que
garantiza (a) reset limpio entre escaneos y (b) que un rechazo NO deje `running:true` colgado.

---

# BACKEND

## 1. `packages/backend/src/api/routes/discovery.ts` (NUEVO — Dev)

### 1.1 Firma del factory + inyección (DIP, idéntico a `createSensorsRouter`)
```ts
import { Router, Request, Response } from 'express';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { DiscoveryReportProps } from '@/core/value_objects/discovery_report';
// Undecorated module: safe to import the container itself (como sensors.ts/devices.ts).
import { container, TYPES } from '@/di_container';

/** Vehículo por defecto de esta app (Seat Ibiza 6F, vehículo de referencia). RF1. */
const DEFAULT_VEHICLE_ID = 'ibiza-6f';

/**
 * Snapshot expuesto por GET /api/discovery/status (RF2/RF3). `report` es la
 * forma serializada (report.toJSON()) o null; `error` es el mensaje si discover() rechazó.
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
- Default param resuelto **en tiempo de llamada** (no en import) → los tests inyectan su propio
  `CodeDiscoveryService` (scanners mock + repo temp) y NUNCA tocan el contenedor/hardware.
  `createApp()` (main.ts) lo llama sin arg → resuelve el servicio real, pero **construir** el
  servicio no accede a hardware (igual que `createSensorsRouter()` ya hace hoy).

### 1.2 Estado en memoria (closure del módulo de la ruta — NO en el servicio)
Dentro de `createDiscoveryRouter`:
```ts
const idle = (): DiscoverySnapshot => ({
  running: false, scanned: 0, total: 0, found: 0, report: null, error: null,
});
let state: DiscoverySnapshot = idle();   // "publicado" = lo que devuelve GET /status
let runSeq = 0;
```

### 1.3 `POST /api/discovery/start` (RF1)
- Si `state.running === true` → **`409`** con body **exacto** `{ error: 'discovery already running' }`.
- Si no: crea un objeto `run` propio, lo **publica** (`state = run`), responde **`202`** con
  `{ runId }` de forma **inmediata** (no `await` de `discover()`), y arranca `discover()` en
  background con callbacks que mutan `run` (no `state`):
```ts
router.post('/api/discovery/start', (_req: Request, res: Response) => {
  if (state.running) {
    return res.status(409).json({ error: 'discovery already running' });
  }
  const run: DiscoverySnapshot = idle();
  run.running = true;
  state = run;                                  // publica el nuevo run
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
      run.found = report.stats.supported;       // found final autoritativo (§0.4)
      run.running = false;
    })
    .catch((err: unknown) => {
      run.error = err instanceof Error ? err.message : String(err);
      run.running = false;                       // RF3/CA3: nunca queda colgado en running:true
    });
  return res.status(202).json({ runId });
});
```
- **Clave anti-contaminación (§0.5):** el `.then/.catch` mutan `run` (capturado), NO `state`. Si
  llega un `start` nuevo, `state` se reasigna a otro objeto; el callback del run viejo sigue
  mutando su propio objeto ya no publicado → sin cross-write. El guard 409 mira `state.running`.
- **No usar `next(error)`**: `discover()` corre fuera del ciclo request/response; su rechazo se
  captura en `.catch` y se refleja en el snapshot, no en el middleware de error.

### 1.4 `GET /api/discovery/status` (RF2/RF3)
```ts
router.get('/api/discovery/status', (_req: Request, res: Response) => {
  res.status(200).json(state);   // forma EXACTA de DiscoverySnapshot
});
```
Siempre `200`. Nunca 409/503. Forma exacta del JSON:
```jsonc
{
  "running": false,
  "scanned": 128, "total": 256, "found": 3,
  "report": { "vehicleId": "ibiza-6f", "ecuAddress": "7E0",
              "codes": [ /* DiscoveredCodeProps[] */ ],
              "stats": { "scanned": 130, "supported": 3, "locked": 0, "inconclusive": 5 } }
      /* o null mientras running / antes de terminar */,
  "error": null   /* o el string del mensaje si discover() rechazó */
}
```
`report` = `report.toJSON()` (`DiscoveryReportProps`); el front lee `report.codes`
(`DiscoveredCodeProps[]`: `{kind,id,ecuAddress,status,payloadLength?,sampleBytes?,nrc?}`).

## 2. `packages/backend/src/main.ts` (MODIFICADO — Dev)
- Import: `import { createDiscoveryRouter } from '@/api/routes/discovery';`
- Registrar junto a los otros routers en `createApp()`, ANTES de `errorHandlerMiddleware`:
```ts
app.use(createSensorsRouter());
app.use(createDiscoveryRouter());   // ← nuevo
app.use(errorHandlerMiddleware);
```

## 3. `packages/backend/tests/integration/discovery_endpoint.test.ts` (NUEVO — Tests)

Patrón supertest idéntico a `sensors_replay.test.ts` / `devices_connect_transport_endpoint.test.ts`:
construir un `CodeDiscoveryService` **real** con scanners **mock** (patrón exacto de
`code_discovery_service.test.ts`: `scanSupportedPids: jest.fn()`, `scanRange: jest.fn()`) y un
`FileCodeCatalogRepository` apuntado a un **temp dir** (`fs.mkdtempSync`), inyectado vía
`createDiscoveryRouter(service)`. NO usar el contenedor.

Helper de app:
```ts
function buildApp(service: CodeDiscoveryService): Express {
  const app = express();
  app.use(express.json());
  app.use(createDiscoveryRouter(service));
  app.use(errorHandlerMiddleware);
  return app;
}
```
Helper de espera (arranque asíncrono → sondear hasta `running:false`, acotado):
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

- **CA1 (200/202 + report):** service con `scanRange` mock que resuelve
  `[DiscoveredCode.create({kind:'DID',id:'0093',ecuAddress:'7E0',status:'SUPPORTED',payloadLength:1,sampleBytes:[0x18]})]`
  y `scanSupportedPids` `[]` (o `[0x0c]`). `POST /start` → `202`, body tiene `runId` (string).
  Luego `waitDone` → `running:false`, `report` no-null, `report.codes` contiene el DID `'0093'`
  con `status:'SUPPORTED'`, `found >= 1`.
- **CA2 (409 sin interrumpir):** para mantener el run "en curso", inyectar un `scanRange` mock
  que devuelve una **promesa diferida** (deferred controlado por el test):
  ```ts
  let release!: () => void;
  const gate = new Promise<DiscoveredCode[]>((r) => { release = () => r([didCode]); });
  const scanRange = jest.fn().mockReturnValue(gate);
  ```
  `POST /start` → `202`. Segundo `POST /start` **mientras** el primero sigue → `409` con
  `{ error: 'discovery already running' }`. Comprobar que el primer escaneo NO se interrumpió:
  `release()`, luego `waitDone` → `running:false` con `report` presente. `scanRange` llamado
  **una sola vez** (el 409 no lanzó un segundo `discover`).
- **CA3 (rechazo → running:false + error):** `scanRange` mock que `mockRejectedValue(new Error('conector caído'))`
  (o `scanSupportedPids` que rechaza). `POST /start` → `202`; `waitDone` → `running:false`,
  `error === 'conector caído'`, `report:null`. Y un `POST /start` posterior vuelve a dar `202`
  (no quedó colgado).

> Nota Tests: usar `delayMs:0` no aplica aquí (los scanners están mockeados; el pacing real no
> corre). El determinismo lo da el mock (resolución inmediata en CA1/CA3, diferida en CA2).

---

# FRONTEND

## 4. `packages/backend/public/js/api_client.js` (MODIFICADO — Dev)

Añadir al final, siguiendo el estilo de `readSensor`/`connectDeviceTransport` (usan el helper
`request()` interno; `request` ya lanza `ApiError` en `!res.ok` y parsea JSON en 2xx):
```js
/**
 * @typedef {Object} DiscoveryStartDTO
 * @property {string} runId
 */

/**
 * @typedef {Object} DiscoveredCodeDTO
 * @property {'PID'|'DID'} kind
 * @property {string} id                 - hex uppercase, sin 0x (p.ej. '0093', '0C')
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
 * POST /api/discovery/start → 202 { runId }. Arranca un escaneo en background.
 * 409 (ya hay uno en curso) LANZA ApiError con .status === 409 (sin caso especial —
 * el llamador decide: p.ej. empezar a sondear igualmente). Ver mountSettings.
 * @returns {Promise<DiscoveryStartDTO>}
 */
export function startDiscovery() {
  return request('/api/discovery/start', { method: 'POST' });
}

/**
 * GET /api/discovery/status → 200 DiscoveryStatusDTO. Siempre 200 (nunca 409/503).
 * @returns {Promise<DiscoveryStatusDTO>}
 */
export function getDiscoveryStatus() {
  return request('/api/discovery/status');
}
```
**Decisión 409 (respuesta a la pregunta de la SPEC):** `startDiscovery()` **NO** hace caso
especial del 409 — deja que `request()` lance `ApiError` (`.status===409`), uniforme con el
resto del cliente. La política ("ya corre uno → sondear igualmente, no es un error fatal") vive
en la vista (`mountSettings`), no en el transporte.

### Tests de api_client (MODIFICADO — Tests, en `web_api_client.test.ts`)
Añadir sin tocar los casos existentes (mismo helper `ok(status,body)`):
- `startDiscovery()` con `ok(202,{runId:'run-1'})` → resuelve `{runId:'run-1'}`; `fetch`
  llamado con `'/api/discovery/start'` y `objectContaining({method:'POST'})`.
- `startDiscovery()` con `ok(409,{error:'discovery already running'})` → **rechaza** con
  `ApiError`, `.status===409`, `.message==='discovery already running'`.
- `getDiscoveryStatus()` con `ok(200,{running:false,scanned:0,total:0,found:0,report:null,error:null})`
  → resuelve ese objeto; `fetch` llamado con `'/api/discovery/status'`.

## 5. `packages/backend/public/index.html` (MODIFICADO — Dev)

Añadir, como último `.view` dentro de `<main class="app-main">` (tras `#telemetry-advanced`,
línea ~209). El DOM estático (ids/clases abajo son **contrato** — `mountSettings` los consulta):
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
- `class="view"` OBLIGATORIO (`showSection` itera `.view`).
- **NO** añadir `<script src=".../settings.js">`: la importa `app.js` dinámicamente (lazy).
- **NO** portar `<div class="toast">` ni el dropdown de perfil del diseño (ya existen en la SPA).
- `mountSettings` rellena `#discovery-log` y `#discovery-results-body`; los limpia en `dispose`.

## 6. `packages/backend/public/js/app.js` (MODIFICADO — Dev)

Clon EXACTO del bloque `telemetry-advanced` ya presente (que sirve de plantilla literal):
1. `SECTIONS`: `const SECTIONS = ['home', 'devices', 'dashboard', 'telemetry-advanced', 'ajustes'];`
2. Junto a `telemetryAdvHandle`:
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
3. Cablear en los DOS puntos existentes (junto a `syncTelemetryAdvanced`):
   - handler `hashchange`: añadir `syncSettings(active);`
   - handler `DOMContentLoaded`: añadir `syncSettings(currentSection());`

## 7. `packages/backend/public/js/views/settings.js` (NUEVO — Dev)

Render **puro** (unit-test CA4) + un helper de copia (CA6) + el **wiring IO** `mountSettings`
(manual-verify + 1 lifecycle test CA5). SIN `window.addEventListener` de auto-init (lo monta
`app.js`). Helper `el(tag,cls,text)` copiado de `telemetry_advanced.js`.

Imports:
```js
import * as api from '../api_client.js';
import { getSensor } from '../sensor_catalog.js';
```

### 7.1 Constantes / oráculos exactos (Tests)
```js
/** Etiquetas EXACTAS del badge de estado (RF7). Oráculo de Tests. */
export const STATUS_LABELS = Object.freeze({
  SUPPORTED: 'Soportado',
  NOT_SUPPORTED: 'No soportado',
  LOCKED: 'Bloqueado',
  NEGATIVE: 'Negativo',
  INCONCLUSIVE: 'Inconcluso',
});

/** Texto EXACTO cuando el código no tiene nombre real en el catálogo (RF7). */
export const UNKNOWN_CODE_NAME = 'Específico del fabricante';
/** Unidad EXACTA cuando no hay nombre real (RF7). */
export const UNKNOWN_CODE_UNIT = '—';

/**
 * Mapa hex(DID)→DID textual del catálogo. ESPEJO de did_codec.ts:defaultDidMap().
 * DRIFT RISK: mantenido a mano; si cambia el codec del backend, actualizar aquí.
 * IDE00202 no tiene DID numérico (bitfield, no se escanea por rango).
 */
const DID_HEX_TO_CATALOG = Object.freeze({ '0093': 'IDE00193', '0001': 'IDE00201' });
```

### 7.2 Resolución de nombre/unidad/código (RF7) — PURO
```js
/**
 * Nombre a mostrar de un código descubierto. DID mapeado en el catálogo → su
 * nombre real; en otro caso UNKNOWN_CODE_NAME. (RF7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeName(code) {
  const catId = code.kind === 'DID' ? DID_HEX_TO_CATALOG[code.id] : undefined;
  const entry = catId ? getSensor(catId) : undefined;
  return entry ? entry.name : UNKNOWN_CODE_NAME;
}

/**
 * Unidad a mostrar; '—' si el código no tiene nombre real. (RF7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeUnit(code) {
  const catId = code.kind === 'DID' ? DID_HEX_TO_CATALOG[code.id] : undefined;
  const entry = catId ? getSensor(catId) : undefined;
  return entry ? entry.unit : UNKNOWN_CODE_UNIT;
}

/**
 * Etiqueta del código: PID → 'XXh'; DID → hex tal cual. (RF7)
 * @param {api.DiscoveredCodeDTO} code
 * @returns {string}
 */
export function formatCodeId(code) {
  return code.kind === 'PID' ? `${code.id}h` : code.id;
}
```
**Oráculos CA4 (Tests):**
- `codeName({kind:'DID',id:'0093',status:'SUPPORTED',...})` === `'Presión Refrigerante HVAC'`;
  `codeUnit(...)` === `'bar'`; `formatCodeId(...)` === `'0093'`.
- `codeName({kind:'DID',id:'00FF',status:'NOT_SUPPORTED',...})` === `'Específico del fabricante'`;
  `codeUnit(...)` === `'—'`.
- `codeName({kind:'PID',id:'0C',status:'SUPPORTED',...})` === `'Específico del fabricante'`;
  `formatCodeId(...)` === `'0Ch'`.

### 7.3 Fila/tabla de resultados (RF7 · CA4) — PURO
```js
/**
 * Una fila <tr> de la tabla de resultados: código · nombre · unidad · badge de estado.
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
 * Cuerpo de la tabla: una fila por código en orden del array. Sin filtrado (RF7:
 * "poblada desde report.codes"). Devuelve un <tbody> nuevo con id de contrato.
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
**Oráculo CA4 (Tests):** con un `report.codes` de ejemplo de 3 códigos (DID `0093` SUPPORTED,
DID `00FF` NOT_SUPPORTED, PID `0C` SUPPORTED):
- `renderResultsBody(codes).querySelectorAll('tr').length === 3`.
- fila `0093`: `.pid-code`==='0093', `.pid-name`==='Presión Refrigerante HVAC',
  `.pid-unit`==='bar', `.pid-badge` clase `status-supported` texto 'Soportado'.
- fila `00FF`: `.pid-name`==='Específico del fabricante', `.pid-unit`==='—',
  `.pid-badge` clase `status-not-supported` texto 'No soportado'.
- fila `0C` (PID): `.pid-code`==='0Ch', `.pid-name`==='Específico del fabricante'.

### 7.4 Progreso + línea de log (RF5/RF6) — PURO
```js
/**
 * Porcentaje de progreso (0–100). total<=0 → 0. Clamp a 100. (RF5)
 * @param {number} scanned @param {number} total
 * @returns {number}
 */
export function progressPercent(scanned, total) {
  if (!(total > 0)) return 0;
  return Math.min(100, (scanned / total) * 100);
}

/**
 * Línea de log agregada de un snapshot (RF6, NO trama a trama).
 * running → 'Escaneados N/T · F encontrados'; terminado → '✓ ...'; error → '✗ ...'.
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
**Oráculos (Tests):** `progressPercent(0,0)===0`; `progressPercent(128,256)===50`;
`progressPercent(300,256)===100`. `statusLogLine({running:true,scanned:10,total:256,found:2,report:null,error:null})`
=== `'Escaneados 10/256 · 2 encontrados'`. `statusLogLine({running:false,error:'x',...})`
comienza con `'✗ Error:'`.

### 7.5 Copiar listado (RF8 · CA6)
```js
/**
 * Copia report.codes (JSON indentado) al portapapeles vía navigator.clipboard.
 * No-op seguro si el portapapeles no está disponible. (RF8/CA6)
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
**Oráculo CA6 (Tests):** mockear `navigator.clipboard = { writeText: jest.fn().mockResolvedValue() }`;
`await copyReport({ codes:[{kind:'DID',id:'0093',...}], ... })`; assert
`writeText` llamado con `JSON.stringify(report.codes, null, 2)` (string exacto).

### 7.6 Wiring IO — `mountSettings` (RF5 · CA5 · manual-verify + 1 lifecycle test)
```js
/**
 * @typedef {Object} SettingsHandle
 * @property {() => void} dispose - detiene el poller, quita listeners, limpia. Idempotente.
 */

/**
 * Monta la vista de ajustes/descubrimiento en `root` (#ajustes): botón iniciar +
 * copiar + barra de progreso + log agregado + tabla de resultados en vivo. IO.
 * Deps inyectables para test headless.
 * @param {HTMLElement} root
 * @param {{ startDiscovery?: typeof api.startDiscovery,
 *          getDiscoveryStatus?: typeof api.getDiscoveryStatus,
 *          intervalMs?: number }} [deps]
 * @returns {SettingsHandle}
 */
export function mountSettings(root, deps = {}) { … }
```
**Comportamiento EXACTO (Dev):**
- `const start = deps.startDiscovery || api.startDiscovery;`
  `const getStatus = deps.getDiscoveryStatus || api.getDiscoveryStatus;`
- Refs por id dentro de `root` / `document`: `#discovery-start`, `#discovery-copy`,
  `#discovery-progress`(+`-fill`,`-label`), `#discovery-log`, `#discovery-results-body`.
- Estado en clausura: `let lastReport = null; let disposed = false;`
- **Poller único:** `const poller = createPoller({ intervalMs: deps.intervalMs ?? 1000, onTick })`.
  `onTick` (async): `const snap = await getStatus();` → `applySnapshot(snap)`. Si `getStatus`
  rechaza, swallow (el loop sobrevive, patrón `createPoller`).
- **`applySnapshot(snap)`:**
  - `progressEl.hidden = false;` fill `.style.width = progressPercent(snap.scanned, snap.total) + '%'`;
    label `= \`${snap.scanned} / ${snap.total}\``.
  - append una `<p class="discovery-log-line">` con `statusLogLine(snap)` a `#discovery-log`
    (y `log.scrollTop = log.scrollHeight`).
  - si `snap.report`: `lastReport = snap.report;`
    `resultsBody.replaceWith(renderResultsBody(snap.report.codes))` **o** `resultsBody
    .replaceChildren(...renderResultsBody(snap.report.codes).childNodes)` (mantener el id);
    `copyBtn.hidden = false`.
  - **si `snap.running === false` → `poller.stop()`** y `startBtn.disabled = false`,
    `startBtn.textContent = 'Volver a escanear'`. (CA5 — el polling se detiene solo.)
- **Botón iniciar (`onStartClick`, async):**
  - `startBtn.disabled = true; startBtn.textContent = 'Escaneando…'; copyBtn.hidden = true;`
    limpiar log/tabla; `progressEl.hidden = false;`
  - `try { await start(); } catch (e) { if (!(e && e.status === 409)) { /* re-habilitar botón + log de error */ startBtn.disabled = false; return; } }`
    (409 = ya corre uno → seguir a sondear igualmente; §4.)
  - `poller.start();`
- **Botón copiar (`onCopyClick`):** `if (lastReport) copyReport(lastReport);`
- **Listeners** (guardar refs para quitarlos en dispose): `startBtn` click → `onStartClick`;
  `copyBtn` click → `onCopyClick`.
- **`dispose()` (idempotente, flag `disposed`):** `poller.stop();` quitar ambos listeners;
  `logEl.replaceChildren(); resultsBody.replaceChildren();`. NO borra el DOM estático de la
  sección (vive en index.html, se reusa al re-montar).

**Oráculo CA5 (lifecycle test, headless, fake timers):**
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
// root = <section id="ajustes"> con el DOM estático del §5 en jsdom
const handle = mountSettings(root, { startDiscovery: start, getDiscoveryStatus: getStatus, intervalMs: 1000 });
root.querySelector('#discovery-start').click();
await Promise.resolve();                    // deja resolver start()
jest.advanceTimersByTime(1000); await flushMicrotasks();  // tick 1 → running:true
jest.advanceTimersByTime(1000); await flushMicrotasks();  // tick 2 → running:false → poller.stop()
const callsAfterStop = getStatus.mock.calls.length;
jest.advanceTimersByTime(5000); await flushMicrotasks();  // no debe seguir sondeando
expect(getStatus.mock.calls.length).toBe(callsAfterStop);   // CA5: polling detenido
expect(root.querySelector('#discovery-results-body').querySelectorAll('tr').length).toBe(done.report.codes.length);
expect(() => handle.dispose()).not.toThrow();               // idempotente
handle.dispose();                                           // 2ª vez no-op
```
(`flushMicrotasks` = `await new Promise(res=>setImmediate(res))` o similar, para drenar las
promesas de `getStatus`/`onTick` entre ticks de fake timers.)

## 8. `packages/backend/public/css/app.css` (MODIFICADO — Dev)

Portar de `docs/design/Diseño-UI-telemetría-OBD/css/settings.css` **verbatim** (valores del
diseño ya verificados), adaptando solo los selectores a los ids/clases del §5. Portar:
`.discovery-panel`, `.discovery-head`, `.discovery-intro`, `.discovery-controls`,
`.discovery-progress`(+`.progress-track`/`.progress-fill`/`.progress-label`), `.discovery-grid`,
`.discovery-log-wrap`/`.discovery-log-head`/`.discovery-log`/`.log-line`, `.discovery-table-wrap`/
`.table-scroll`/`.pid-table`/`.pid-code`/`.pid-unit`/`.pid-badge`(+variantes `status-*`),
`@media` responsive (sin scroll horizontal — NF). `.adv-header`/`.adv-sub` YA existen (0020) → no
re-portar. `.btn`/`.btn.primary`/`.mono` YA existen (0018). Reusar `--accent`/tokens de 0018.
- No portar el `<div class="toast">`/`css` del toast del diseño (fuera de alcance; el copiado
  no muestra toast — se puede omitir feedback visual o reusar un estilo existente si trivial).

---

## 9. Archivos a crear/modificar (responsable) — dos parejas Tests/Dev EN PARALELO

Backend y frontend son **conjuntos de ficheros totalmente disjuntos y sin dependencia de
importación** (el front no importa backend; el contrato del `api_client` lo fija este documento).
Recomendado: **dos parejas Tests/Dev en paralelo** (una backend, una frontend), cada una contra
este contrato. Dentro de cada pareja, Tests escribe SOLO en `tests/`, Dev SOLO en `src/`/`public/`.

### Backend (Pareja A)
| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/src/api/routes/discovery.ts` | NUEVO — router `POST /start` (202/409) + `GET /status`; estado en closure (§1) | Dev |
| `packages/backend/src/main.ts` | MODIFICADO — `app.use(createDiscoveryRouter())` (§2) | Dev |
| `packages/backend/tests/integration/discovery_endpoint.test.ts` | NUEVO — CA1/CA2/CA3 (supertest + scanners mock + repo temp) (§3) | Tests |

### Frontend (Pareja B)
| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/public/js/api_client.js` | MODIFICADO — `startDiscovery()`/`getDiscoveryStatus()` + typedefs (§4) | Dev |
| `packages/backend/public/index.html` | MODIFICADO — `<section id="ajustes" class="view">` (§5) | Dev |
| `packages/backend/public/js/app.js` | MODIFICADO — `SECTIONS`+='ajustes'; `syncSettings` lazy (§6) | Dev |
| `packages/backend/public/js/views/settings.js` | NUEVO — puros (name/row/table/progress/log) + `copyReport` + `mountSettings` (§7) | Dev |
| `packages/backend/public/css/app.css` | MODIFICADO — portar `.discovery-*`/`.pid-*` de settings.css (§8) | Dev |
| `packages/backend/tests/unit/web_settings_render.test.ts` | NUEVO — CA4 (`codeName`/`codeUnit`/`formatCodeId`/`renderResultsBody`/`progressPercent`/`statusLogLine`) + CA6 (`copyReport`) (§7.2–7.5) | Tests |
| `packages/backend/tests/unit/web_settings_lifecycle.test.ts` | NUEVO — CA5 (`mountSettings` arranca/detiene poller; dispose idempotente) (§7.6) | Tests |
| `packages/backend/tests/unit/web_api_client.test.ts` | MODIFICADO — 3 casos `startDiscovery`/`getDiscoveryStatus` (§4), sin tocar los existentes | Tests |

**Infra de test (no tocar):** integración corre en el jest project node (supertest, `@/`);
unit web corre en el jest project `web` (jsdom, `tsconfig.jest-web.json`, imports
`../../public/js/...`). Ejecutar por ruta directa (Windows):
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent` y
`... --selectProjects <node> ...`. `settings.js` NO tiene auto-init → seguro de importar en jsdom.
Deben seguir verdes: `web_api_client.test.ts` (casos previos), `web_telemetry_advanced_*`,
`web_home_render`, y las suites de integración existentes (`sensors_replay`, `health_endpoint`,
`web_shell_static`).

---

## 10. Reparto Tests ↔ Dev (contratos exactos = verde a la primera)

Tests escribe contra ESTE contrato (no contra código verde); Dev implementa EXACTAMENTE esta
forma. Contrato que Tests da por sentado:
- **Backend:** cuerpo 409 EXACTO `{ error: 'discovery already running' }`; 202 con `{ runId }`
  (string); forma EXACTA de `DiscoverySnapshot` en GET `/status`; `report` = `report.toJSON()`;
  `error` string en rechazo, `running:false` tras terminar/fallar; `vehicleId` = `'ibiza-6f'`.
- **Frontend:** nombres de export (`STATUS_LABELS`, `UNKNOWN_CODE_NAME`, `UNKNOWN_CODE_UNIT`,
  `codeName`, `codeUnit`, `formatCodeId`, `renderResultRow`, `renderResultsBody`,
  `progressPercent`, `statusLogLine`, `copyReport`, `mountSettings`, `SettingsHandle`); textos
  EXACTOS de `STATUS_LABELS`/`UNKNOWN_CODE_NAME`/`UNKNOWN_CODE_UNIT`; clases/ids DOM EXACTOS
  (`#discovery-start`, `#discovery-copy`, `#discovery-progress(-fill/-label)`, `#discovery-log`,
  `#discovery-results-body`, `.pid-row`, `.pid-code`, `.pid-name`, `.pid-unit`,
  `.pid-badge status-<status>`); firmas de `copyReport(report)` y
  `mountSettings(root,{startDiscovery,getDiscoveryStatus,intervalMs})`; funciones API
  `startDiscovery()`/`getDiscoveryStatus()` con las URLs/métodos del §4.
- Oráculos de valores calculados por estructura/fórmula (no ejemplos a mano) → sin riesgo de
  oráculo mal calculado (LESSONS §14). El único mapa hand-maintained (`DID_HEX_TO_CATALOG`) es
  copia verificada de `defaultDidMap()` — 2 entradas, marcado DRIFT RISK.

---

## 11. RF/CA → dónde se verifica

| Req | Verificación |
|---|---|
| RF1 (POST /start 202/409, background) | `discovery_endpoint.test.ts` CA1/CA2 (integración) |
| RF2 (GET /status snapshot) | `discovery_endpoint.test.ts` CA1 (forma del JSON) |
| RF3 / CA3 (rechazo → running:false + error) | `discovery_endpoint.test.ts` CA3 |
| RF4 (SECTIONS + section + sync) | `app.js`+`index.html` (manual-verify navegando `#ajustes`); mount cubierto por lifecycle |
| RF5 / CA5 (poll + para al terminar) | `web_settings_lifecycle.test.ts` (fake timers) |
| RF6 (log agregado) | `statusLogLine` (unit) + verificación visual manual |
| RF7 / CA4 (tabla + nombre real) | `codeName`/`codeUnit`/`renderResultsBody` (unit) |
| RF8 / CA6 (copiar JSON) | `copyReport` con `navigator.clipboard` mock (unit) |
| NF (no bloquea event loop; responsive) | 202 inmediato = por diseño (background); responsive = **verificación manual del usuario** |

CAs que NO se cierran headless (marcar como **verificación manual del usuario** al mover a
completed/): aspecto/responsive (NF CSS) y la navegación real `#ajustes` (RF4 mount/dispose en
navegador — el lifecycle test cubre el mount headless).

---

## 12. Riesgos + mitigación (coste trivial)

1. **Estado colgado en `running:true` tras un rechazo (RF3)** — mitigado por el `.catch` que
   siempre pone `run.running=false` (§1.3); CA3 lo verifica.
2. **Contaminación entre escaneos sucesivos** — mitigado por capturar el objeto `run` en la
   clausura del `.then/.catch` en vez de la variable de módulo `state` (§0.5/§1.3). Coste: 0
   (es la forma de escribirlo).
3. **Arranque asíncrono → test flaky** — mitigado con el helper `waitDone` (sondeo acotado del
   endpoint de status) en vez de `sleep` fijo (§3). CA2 usa una promesa **diferida** controlada
   por el test para mantener el run "en curso" de forma determinista (sin timing real).
4. **`startDiscovery` 409 tratado como error fatal en la UI** — mitigado: la vista distingue
   `e.status===409` y sigue sondeando en vez de abortar (§7.6). El transporte NO hace caso
   especial (uniforme). Coste: 1 `if`.
5. **Poller que no se detiene (fuga)** — `applySnapshot` llama `poller.stop()` en cuanto
   `running===false`; `dispose` también lo para y es idempotente (flag `disposed`). CA5 lo
   verifica. Review debe apuntar a la correctitud de `onTick`/`applySnapshot`/`dispose` (wiring
   IO manual-verify, LESSONS §12).
6. **Mismatch de identificador DID (§0.2)** — resuelto con `DID_HEX_TO_CATALOG` (espejo de
   `defaultDidMap`, 2 entradas, DRIFT RISK marcado). No introduce dependencia front→backend.
7. **`settings.js` auto-init** — NO debe tener `window.addEventListener('DOMContentLoaded')`; lo
   monta `app.js` lazy (§6). Si se añadiera, montaría en secciones no activas y con side effects
   al importar en jsdom.
8. **Doble mount en hashchange rápido** — guard `settingsMounting` + `if (settingsHandle) return`
   (clon de `syncTelemetryAdvanced`); `dispose` idempotente → re-entrada segura.

**Sin import circular:** `discovery.ts` → `{code_discovery_service, uds_did_scanner(types),
discovery_report(types), di_container}` (todas ya importadas por otras rutas; `di_container` es
módulo undecorated, seguro). `settings.js` → `{api_client, sensor_catalog}` (dirección única);
`app.js` importa `settings.js` solo por import dinámico (sin ciclo estático).
