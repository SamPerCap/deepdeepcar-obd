# SPEC 0020 — Contrato de Arquitectura (Telemetría avanzada · lista completa + gráfica ampliada)

Tier M. Front puro (`packages/backend/public`). **Orquestación/listado, cero motor nuevo.**
Reutiliza al 100% los componentes de 0019 (`sensor_display_catalog.js`, `gauge.js`,
`boolean_indicator.js`, `chart.js`), el catálogo real (`sensor_catalog.js`), el patrón de
polling (`polling.js`) y el patrón mount/dispose-al-salir del visor 3D (0016, `app.js`
`syncVehicle3d`). Tests trabajan en `tests/`, Dev en `public/`, en paralelo, contra los
contratos exactos de este documento.

---

## 0. Reconciliación de alcance — DEBE leerse primero (4 hallazgos)

### 0.1 La vista NO existe en `SECTIONS` ni hay `<section>` en el DOM (RF1 real)
`app.js:7` define `const SECTIONS = ['home', 'devices', 'dashboard'];` y `index.html` no
tiene `<section id="telemetry-advanced">`. El enlace del dropdown de perfil
(`index.html:120`, `<a href="#telemetry-advanced">`) ya existe (0018) pero apunta a una
sección inexistente → hoy `currentSection()` cae a `'home'`. RF1 =
**(a)** añadir `'telemetry-advanced'` a `SECTIONS`; **(b)** añadir la `<section
id="telemetry-advanced" class="view" ...>` a `index.html`; **(c)** cablear mount/dispose
lazy en `app.js` con el mismo patrón que `syncVehicle3d`. El enlace del dropdown NO se
toca (ya está); no se añade `data-nav` (queda fuera de `.app-nav`, sin `aria-current` —
aceptable, es un enlace de dropdown, no de la nav principal).

### 0.2 `chart.js` NO acepta tamaño → el modal "Ampliar" lo necesita (RF5 "a mayor tamaño")
`chart.js:52-56` fija `width:400, height:120` en `uOpts`. RF5 pide "mismo componente, más
ancho/alto". **Mitigación de coste trivial (aplicar de entrada, CLAUDE.md §4.2):** añadir
`width`/`height` OPCIONALES a `ChartOptions` con **defaults 400/120**. Los 6 tests de
`web_chart_window.test.ts` NO inspeccionan `uOpts.width/height` → siguen verdes con los
defaults. El modal pasa `{ width: 600, height: 300 }`. Es la única modificación transversal.

### 0.3 Sincronización Home↔Avanzada sin recargar (RF4/CA3) requiere tocar `home.js`
`home.js:initHomeView` se ejecuta **una sola vez** en `DOMContentLoaded` y NO se re-monta al
navegar a `#home` (el router solo hace show/hide). La vista Home permanece montada mientras
`#telemetry-advanced` está activa. Por tanto, un anclaje hecho desde la avanzada NO se
reflejaría en el grid de Home (construido con el `pinned` viejo) sin un mecanismo de aviso.

- **`storage` event** NO sirve (solo dispara entre pestañas, no en la misma pestaña).
- **Mecanismo elegido (unidireccional, sin bucles):** la vista avanzada, tras `savePinned`,
  despacha `new CustomEvent(PINNED_CHANGED_EVENT)` en `document`. `home.js` (montada siempre)
  escucha ese evento y hace `pinned = loadPinned(); rebuildGrid();`. La Home NO despacha en
  sus propias mutaciones (ya llama `rebuildGrid()` directo) → sin realimentación/bucle. La
  avanzada NO escucha el evento (se re-monta fresco desde `loadPinned()` cada vez que se
  activa) → dirección única Avanzada→Home.

Esto obliga a listar **`home.js` como MODIFICADO** (no estaba en "Archivos Afectados" de la
SPEC; es una desviación documentada, coste ~3 líneas) y **`sensor_display_catalog.js` como
MODIFICADO** (añade la constante compartida del nombre del evento — fuente única).

### 0.4 Categorías reales colapsan a 1 (`'Climatización'`) — el filtro NO asume número fijo
Los 3 DIDs de `DISPLAY_META` son todos `category:'Climatización'`. `listCategories` produce
`['Todos', 'Climatización']` (2 chips) hoy; el componente es data-driven y crece solo. Tests
de `applyFilter` construyen filas con `data-category` sintéticas mixtas para probar que
discrimina (el catálogo real mono-categoría no lo probaría).

---

## 1. `app.js` (MODIFICADO — Dev · IO/manual-verify)

### 1.1 Registrar la sección (RF1a)
```js
const SECTIONS = ['home', 'devices', 'dashboard', 'telemetry-advanced'];
```

### 1.2 Mount/dispose lazy — clon EXACTO del patrón `syncVehicle3d` (RF1c, NF "lazy", CA6)
Añadir junto a `vehicle3dHandle`:
```js
/** @type {import('./views/telemetry_advanced.js').TelemetryAdvancedHandle|null} */
let telemetryAdvHandle = null;
/** Guards the async import/mount window against re-entrant double-mounts. */
let telemetryAdvMounting = false;

/**
 * Lazy-mount the advanced telemetry view when its section is active; dispose on
 * leave (poller/charts/listeners freed — CA6). Never lets an exception blank the SPA.
 * @param {string} activeId
 * @returns {Promise<void>}
 */
async function syncTelemetryAdvanced(activeId) {
  if (activeId !== 'telemetry-advanced') {
    telemetryAdvHandle?.dispose();
    telemetryAdvHandle = null;
    return;
  }
  if (telemetryAdvHandle || telemetryAdvMounting) return;
  const root = document.getElementById('telemetry-advanced');
  if (!root) return;
  telemetryAdvMounting = true;
  try {
    const { mountTelemetryAdvanced } = await import('./views/telemetry_advanced.js');
    telemetryAdvHandle = mountTelemetryAdvanced(root);
  } catch {
    telemetryAdvHandle = null;
  } finally {
    telemetryAdvMounting = false;
  }
}
```
Wire en los DOS puntos existentes (junto a `syncVehicle3d`):
- en el handler de `hashchange`: `syncTelemetryAdvanced(active);`
- en el handler de `DOMContentLoaded`: tras `showSection(currentSection())`, añadir
  `syncTelemetryAdvanced(currentSection());`

**Decisión clave:** import dinámico → el módulo NO se descarga hasta la primera visita
(lazy real). `telemetry_advanced.js` por tanto **NO** se auto-inicializa en `DOMContentLoaded`
(a diferencia de `home.js`/`dashboard.js`); lo monta `app.js`, igual que `vehicle_3d.js`.

---

## 2. `index.html` (MODIFICADO — Dev)

Añadir una nueva `<section>` dentro de `<main class="app-main">`, tras `#dashboard`
(línea ~192), como último `.view`:
```html
<section id="telemetry-advanced" class="view" data-section="telemetry-advanced" hidden>
  <div class="adv-header">
    <h1>Telemetría avanzada</h1>
    <p class="adv-sub">Todos los sensores de la centralita OBD-II. Ancla hasta 3 a la pantalla principal.</p>
  </div>
  <div class="adv-filters" id="adv-filters"></div>
  <div class="sensor-list" id="adv-sensor-list"></div>
</section>
```
- `class="view"` es OBLIGATORIO: `showSection` (`app.js:65`) hace `section.hidden =
  section.id !== id` iterando `.view`.
- Los dos contenedores (`#adv-filters`, `#adv-sensor-list`) los rellena
  `mountTelemetryAdvanced`; se limpian en `dispose`.
- **NO** añadir `<script src=".../telemetry-advanced.js">` (la vista la importa `app.js`
  dinámicamente; no es entry-script). **NO** añadir el modal aquí: lo inyecta
  `mountTelemetryAdvanced` en `document.body` y lo retira en `dispose` (§4).
- El `<title>` y el header/topnav NO se tocan.

---

## 3. `public/js/views/telemetry_advanced.js` (NUEVO — Dev)

Módulo con render **puro** (unit-test) + un **seam de modal** (unit-test) + el **wiring IO**
`mountTelemetryAdvanced` (manual-verify + 1 test de lifecycle). SIN
`window.addEventListener` de auto-init. Usa el helper `el(tag,cls,text)` (copiar el mismo de
`home.js`/`widgets_grid.js`).

```js
import * as api from '../api_client.js';
import { SENSOR_CATALOG } from '../sensor_catalog.js';
import {
  getDisplayMeta, DISPLAY_META, MAX_WIDGETS, loadPinned, savePinned, PINNED_CHANGED_EVENT,
} from '../sensor_display_catalog.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createChart } from '../chart.js';
import { createPoller } from '../polling.js';
import { VIZ_LABEL } from './widgets_grid.js';   // reutiliza etiqueta legible del vizKind
```

### 3.1 Constantes de texto (oráculos exactos — Tests)
```js
/** Chip/estado del filtro "sin categoría" (muestra todo). */
export const ALL_CATEGORY = 'Todos';

/** Etiquetas EXACTAS del botón de anclar por estado (RF3). */
export const PIN_LABELS = Object.freeze({
  pinned: 'Anclado ✓',
  available: 'Anclar a inicio',
  limit: 'Límite alcanzado',
});
```

### 3.2 Filtro por categoría (RF2 · CA2) — PURO

```js
/**
 * Categorías del catálogo en orden de aparición, precedidas de ALL_CATEGORY.
 * OCP: derivadas del catálogo real, sin lista fija. DIDs sin meta se ignoran.
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @returns {string[]}  ej. ['Todos','Climatización']
 */
export function listCategories(dids, resolve) {
  const out = [ALL_CATEGORY];
  for (const did of dids) {
    const m = resolve(did);
    if (m && out.indexOf(m.category) === -1) out.push(m.category);
  }
  return out;
}

/**
 * Muestra/oculta filas del contenedor según categoría. Una fila coincide si
 * category===ALL_CATEGORY o row.dataset.category===category. Setea row.hidden.
 * PURA respecto a globals (DOM-in). (CA2)
 * @param {HTMLElement} listEl  - contenedor con filas .sensor-row[data-category]
 * @param {string} category
 * @returns {number} nº de filas visibles tras aplicar.
 */
export function applyFilter(listEl, category) {
  let visible = 0;
  for (const row of listEl.querySelectorAll('.sensor-row')) {
    const match = category === ALL_CATEGORY || row.dataset.category === category;
    row.hidden = !match;
    if (match) visible += 1;
  }
  return visible;
}
```

**Oráculos CA2 (Tests):** construir a mano un `<div>` con 3 `.sensor-row` (`data-category`
= `'A'`,`'A'`,`'B'`). `applyFilter(div,'Todos')===3` y ningún `hidden`.
`applyFilter(div,'A')===2` (la de `'B'` con `hidden===true`). `applyFilter(div,'Z')===0`
(todas `hidden`). También sobre `buildSensorList(...)` real: `applyFilter(list,'Climatización')`
=== 3 (todas), `applyFilter(list,'Otra')` === 0.

### 3.3 Chips de filtro (render puro)

```js
/**
 * Contenedor de chips de filtro. El chip cuyo `data-category===active` lleva `.active`.
 * Wiring del click en mountTelemetryAdvanced (delegación).
 * @param {string[]} categories  - salida de listCategories
 * @param {string} active
 * @returns {HTMLElement} <div class="adv-filters"> de <button class="filter-chip" data-category>…
 */
export function renderFilterChips(categories, active) { … }
```
Cada chip: `<button class="filter-chip{ active? ' active':''}" type="button"
data-category="{cat}">{cat}</button>`. **Oráculo (Tests):** `renderFilterChips(['Todos','Climatización'],'Todos')`
→ `querySelectorAll('.filter-chip').length===2`; el `[data-category="Todos"]` tiene
`.active`, el otro no.

### 3.4 Botón de anclar (RF3 · CA4) — PURO

```js
/**
 * Estado del botón de anclar de un DID según el set anclado.
 * @param {string} did
 * @param {string[]} pinned
 * @returns {'pinned'|'available'|'limit'}
 */
export function pinButtonState(did, pinned) {
  if (pinned.indexOf(did) !== -1) return 'pinned';
  if (pinned.length >= MAX_WIDGETS) return 'limit';
  return 'available';
}

/**
 * Botón de anclar/desanclar. `pinned` → clase `.pinned` (habilitado, permite desanclar);
 * `limit` → DISABLED; `available` → habilitado. Data-hook `data-pin-key` para delegación.
 * @param {string} did
 * @param {'pinned'|'available'|'limit'} state
 * @returns {HTMLButtonElement}
 */
export function renderPinButton(did, state) {
  const btn = /** @type {HTMLButtonElement} */ (el('button',
    state === 'pinned' ? 'sensor-pin-btn pinned' : 'sensor-pin-btn', PIN_LABELS[state]));
  btn.type = 'button';
  btn.dataset.pinKey = did;
  if (state === 'limit') btn.disabled = true;
  return btn;
}

/**
 * Recalcula IN-PLACE el estado de todos los botones `[data-pin-key]` bajo `container`
 * (clase + textContent + disabled) sin recrear filas ni tocar los charts. Se llama tras
 * cada anclar/desanclar (anclar puede volver 'limit' a los demás). PURA (DOM-in).
 * @param {HTMLElement} container
 * @param {string[]} pinned
 * @returns {void}
 */
export function syncPinButtons(container, pinned) {
  for (const btn of container.querySelectorAll('[data-pin-key]')) {
    const st = pinButtonState(btn.dataset.pinKey, pinned);
    btn.className = st === 'pinned' ? 'sensor-pin-btn pinned' : 'sensor-pin-btn';
    btn.textContent = PIN_LABELS[st];
    btn.disabled = st === 'limit';
  }
}
```

**Oráculos CA4 (Tests):**
- `pinButtonState('IDE00193', ['IDE00193','IDE00201','IDE00202'])==='pinned'`.
- `pinButtonState('IDE00193', ['IDE00201','IDE00202'])==='available'` (2/3, hay hueco).
- Con 3 anclados y un DID no anclado ficticio: `pinButtonState('IDE99999', ['IDE00193','IDE00201','IDE00202'])==='limit'`.
- `renderPinButton('x','limit').disabled===true` y `.textContent==='Límite alcanzado'`;
  `renderPinButton('x','available').textContent==='Anclar a inicio'` y `disabled===false`;
  `renderPinButton('x','pinned')` tiene clase `pinned`, `.textContent==='Anclado ✓'`,
  `disabled===false` (permite desanclar).
- `syncPinButtons`: tras construir una lista y anclar hasta 3, todos los botones `available`
  restantes pasan a `limit` (disabled) y el anclado a `pinned`.

### 3.5 Fila de sensor (RF3 · CA1) — PURO, reutiliza viz de 0019

```js
/**
 * Fila de un sensor. Reutiliza SIN duplicar: line → <div class="widget-chart"> (mount uPlot)
 * + botón Ampliar; gauge → renderGauge(meta,value); boolean → renderBooleanIndicator.
 * value=null = estado sin-datos (real: backend 503 sin hardware). Datos por textContent.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-row" data-did data-category>
 */
export function renderSensorRow(meta, value, pinned) { … }
```
Estructura DOM EXACTA:
```
<div class="sensor-row" data-did="{meta.did}" data-category="{meta.category}">
  <div class="sensor-info">
    <span class="sensor-category-tag">{meta.category}</span>
    <h3>{meta.name}</h3>
  </div>
  <div class="sensor-viz">
    <!-- line: -->   <div class="widget-chart" data-did="{meta.did}"></div>
                     <button class="sensor-expand-btn" type="button" data-expand-key="{meta.did}" aria-label="Ampliar">{EXPAND_SVG}</button>
    <!-- gauge: -->  {renderGauge(meta, value)}          (produce .gauge-wrap.small)
    <!-- boolean: --> {renderBooleanIndicator(value != null && value !== 0)}
  </div>
  <div class="sensor-value">
    <!-- line/gauge: --> <span class="sensor-value-num mono"><b>{value|—}</b><small>{meta.unit}</small></span>
    <!-- boolean: -->    <span class="sensor-value-num mono"><b>—</b></span>   (sin unit; el ON/OFF vive en la viz)
  </div>
  {renderPinButton(meta.did, pinButtonState(meta.did, pinned))}
</div>
```
- El botón "Ampliar" (`data-expand-key`) SOLO se emite para `vizKind==='line'` (RF5).
- El `.widget-chart` es un `<div>` (mount de uPlot), **nunca** `<canvas>` a mano (CA5).
- Para line/gauge el valor inicial es `—` (sin-datos); el poller lo actualiza.

```js
/**
 * Lista completa: una fila por DID del catálogo, en orden. DIDs sin meta se omiten. (CA1)
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-list" id="adv-sensor-list">
 */
export function buildSensorList(dids, resolve, pinned) { … }
```
**Oráculo CA1 (Tests):** `buildSensorList(SENSOR_CATALOG.map(s=>s.did), getDisplayMeta,
['IDE00193'])`: `querySelectorAll('.sensor-row').length===3`; cada fila tiene
`data-category==='Climatización'`; la fila `IDE00201` (line) tiene `.widget-chart` y
`[data-expand-key]`; `IDE00193` (gauge) tiene `.gauge-wrap`; `IDE00202` (boolean) tiene
`.sensor-bitfield`; el botón de `IDE00193` es `pinned` (`Anclado ✓`), los otros dos
`available` (`Anclar a inicio`).

### 3.6 Seam del modal "Ampliar" (RF5 · CA5) — FACTORY unit-testeable

```js
/**
 * @typedef {Object} ExpandModal
 * @property {(meta:import('../sensor_display_catalog.js').ResolvedMeta)=>void} open
 * @property {()=>void} close
 * @property {(ts:number,value:number)=>void} push   - alimenta la gráfica si está abierta.
 * @property {()=>(string|null)} currentDid
 * @property {()=>boolean} isOpen
 */

/**
 * Controlador del modal de gráfica ampliada. Monta UNA instancia createChart a mayor
 * tamaño (width 600 / height 300) al abrir y la DESTRUYE al cerrar. `open` cierra
 * defensivamente cualquier instancia previa → como mucho 1 chart vivo; sin fugas en
 * aperturas repetidas (mismo patrón de verificación que 0016 CA3). createChart inyectable.
 * @param {HTMLElement} backdrop  - el #adv-chart-backdrop (§4)
 * @param {{ createChart?: typeof createChart }} [deps]
 * @returns {ExpandModal}
 */
export function createExpandModal(backdrop, deps = {}) {
  const make = deps.createChart || createChart;
  const mount = backdrop.querySelector('.chart-expanded-mount');
  let chart = null;
  let did = null;
  const close = () => {
    if (chart) { chart.destroy(); chart = null; }
    did = null;
    backdrop.hidden = true;
  };
  const open = (meta) => {
    close();                                   // destruye cualquier previa (no leak)
    backdrop.querySelector('.modal-chart-title').textContent = meta.name;
    backdrop.querySelector('.modal-chart-sub').textContent = `${meta.category} · ${VIZ_LABEL.line}`;
    chart = make(mount, { label: meta.name, width: 600, height: 300 });
    did = meta.did;
    backdrop.hidden = false;
  };
  const push = (ts, value) => { if (chart) chart.push(ts, value); };
  return { open, close, push, currentDid: () => did, isOpen: () => backdrop.hidden === false };
}
```

**Oráculos CA5 (Tests, `createChart` spy):**
```js
const destroy = jest.fn();
const spy = jest.fn(() => ({ push: jest.fn(), reset: jest.fn(), destroy, size: () => 0 }));
const backdrop = /* DOM del §4 construido en jsdom */;
const modal = createExpandModal(backdrop, { createChart: spy });
const meta = getDisplayMeta('IDE00201');
modal.open(meta); modal.close();
modal.open(meta); modal.close();
modal.open(meta); modal.close();
expect(spy).toHaveBeenCalledTimes(3);                       // una instancia por apertura
expect(destroy).toHaveBeenCalledTimes(3);                   // destruida en cada cierre → sin acumulación
expect(spy.mock.calls[0][1]).toEqual(expect.objectContaining({ label: 'Corriente N280 Compresor', width: 600, height: 300 }));
expect(modal.isOpen()).toBe(false);
```
(Verifica: monta `createChart`/uPlot — no dibujo a mano — y no fuga instancias entre
aperturas.)

### 3.7 Wiring IO — `mountTelemetryAdvanced` (CA3/CA4/CA6 · manual-verify + 1 lifecycle test)

```js
/**
 * @typedef {Object} TelemetryAdvancedHandle
 * @property {() => void} dispose - detiene poller, destruye charts (filas + modal), quita
 *   listeners, retira el modal del body y limpia la sección. Idempotente. (CA6)
 */

/**
 * Monta la vista avanzada en `root` (#telemetry-advanced): chips de filtro + lista de filas
 * + charts de línea + poller único + modal "Ampliar". IO/side-effecting. Devuelve un handle
 * con dispose() (patrón 0016). Deps inyectables para test headless.
 * @param {HTMLElement} root
 * @param {{ createChart?: typeof createChart, readSensor?: typeof api.readSensor,
 *          intervalMs?: number }} [deps]
 * @returns {TelemetryAdvancedHandle}
 */
export function mountTelemetryAdvanced(root, deps = {}) { … }
```

**Comportamiento EXACTO de `mountTelemetryAdvanced` (Dev):**
- `const make = deps.createChart || createChart;` `const read = deps.readSensor || api.readSensor;`
- `const dids = SENSOR_CATALOG.map((s) => s.did);`
- `let pinned = loadPinned();`  (estado mutable en la clausura)
- **Filtro:** `const categories = listCategories(dids, getDisplayMeta);` `let activeCat = ALL_CATEGORY;`
  Rellenar `#adv-filters` con `renderFilterChips(categories, activeCat)`.
- **Lista:** rellenar `#adv-sensor-list` con las filas de `buildSensorList(dids, getDisplayMeta, pinned)`.
  (Construir la lista y `filtersEl.replaceChildren(...)` / `listEl.replaceChildren(...)`; los
  contenedores YA existen en `index.html`.)
- **Charts de línea (`charts = new Map()`):** por cada DID con `vizKind==='line'`, localizar su
  `.widget-chart[data-did]` y `charts.set(did, mountLine(mount, meta))` donde
  `mountLine(el, meta) => make(el, { label: meta.name })`. (Mismo seam que 0019
  `mountLineWidget`, pero con `make` inyectable.)
- **Modal:** `const backdrop = ensureExpandModal();` `const expand = createExpandModal(backdrop, { createChart: make });`
- **Poller único** (`createPoller({ intervalMs: deps.intervalMs ?? 2000, onTick })`):
  `onTick` por cada DID: `try { applyReading(meta, (await read(did)).value); } catch { /* keep no-data */ }`.
  `applyReading`:
    - line → `charts.get(did)?.push(Date.now(), value)`; actualizar `.sensor-value-num b`.textContent
      de la fila; si `expand.currentDid()===did` → `expand.push(Date.now(), value)`.
    - gauge → `row.querySelector('.gauge-wrap')?.replaceWith(renderGauge(meta, value))`.
    - boolean → `row.querySelector('.sensor-bitfield')?.replaceWith(renderBooleanIndicator(value !== 0))`.
  Errores/503 dejan la fila en sin-datos (no rompen el loop) — igual que `dashboard.js:onTick`.
- **Listeners (guardar refs para quitarlos en dispose):**
  - `#adv-filters` click (delegación `[data-category]`): set `activeCat`, actualizar `.active`
    en los chips (o re-`renderFilterChips`), `applyFilter(listEl, activeCat)`.
  - `#adv-sensor-list` click (delegación):
    - `[data-pin-key]` → **toggle**: si `pinned.includes(did)` → `splice` (desanclar); si no y
      `pinned.length < MAX_WIDGETS` → `push` (anclar); si no (`limit`) → no-op. Luego
      `savePinned(pinned)`; `syncPinButtons(listEl, pinned)`; **`document.dispatchEvent(new
      CustomEvent(PINNED_CHANGED_EVENT))`** (sincroniza Home, §0.3). Respetar `activeCat`:
      re-aplicar `applyFilter(listEl, activeCat)` no es necesario (toggle no cambia categorías).
    - `[data-expand-key]` → `expand.open(getDisplayMeta(did))`.
  - `#adv-chart-close` click y click en `backdrop` (target===backdrop) → `expand.close()`.
- **`dispose()` (idempotente, CA6):**
  ```
  poller.stop();
  for (const c of charts.values()) c.destroy();  charts.clear();
  expand.close();                                  // destruye el chart del modal
  quitar los listeners añadidos (filters/list/close/backdrop);
  backdrop.remove();                               // retira el modal del body
  filtersEl.replaceChildren(); listEl.replaceChildren();  // limpia la sección
  ```
  Guardar un flag `disposed` para hacerlo idempotente (como `vehicle_3d.js`).

`ensureExpandModal()` (privada): si `#adv-chart-backdrop` ya existe lo devuelve; si no, crea el
DOM del §4 en `document.body` (una vez) y lo devuelve. `dispose` lo elimina → re-mount lo
recrea limpio.

**Oráculo CA6 (lifecycle test, headless):**
```js
jest.useFakeTimers();
const destroy = jest.fn();
const make = jest.fn(() => ({ push: jest.fn(), reset: jest.fn(), destroy, size: () => 0 }));
const read = jest.fn(() => Promise.reject(new Error('503')));  // sin hardware
// root = <section> con #adv-filters + #adv-sensor-list en jsdom
const handle = mountTelemetryAdvanced(root, { createChart: make, readSensor: read, intervalMs: 1000 });
expect(root.querySelectorAll('.sensor-row').length).toBe(3);   // se pintó (CA1 vía mount)
expect(make).toHaveBeenCalledTimes(1);                         // 1 chart de línea (IDE00201)
handle.dispose();
expect(destroy).toHaveBeenCalledTimes(1);                      // chart de la fila destruido
expect(document.getElementById('adv-chart-backdrop')).toBeNull(); // modal retirado
read.mockClear();
jest.advanceTimersByTime(3000);
expect(read).not.toHaveBeenCalled();                           // poller detenido (sin fugas)
expect(() => handle.dispose()).not.toThrow();                  // idempotente
```
(Verifica mount→unmount sin fuga de charts/timers; re-mount seguro por el flag `disposed`.)

---

## 4. Modal "Ampliar" — DOM inyectado en `document.body` (Dev, dentro de `ensureExpandModal`)

Reutiliza `chart.js`/uPlot; **NO** reproduce los ejes X/Y a mano del diseño (RF5). Sin
`.chart-y-axis`/`.chart-x-axis`/`<canvas>` manuales — un `<div>` mount para uPlot.
```html
<div class="modal-backdrop" id="adv-chart-backdrop" hidden>
  <div class="modal modal-wide modal-chart" role="dialog" aria-modal="true" aria-labelledby="adv-chart-title">
    <div class="modal-head">
      <h3 id="adv-chart-title" class="modal-chart-title"></h3>
      <button class="modal-close" id="adv-chart-close" aria-label="Cerrar">✕</button>
    </div>
    <p class="modal-sub modal-chart-sub"></p>
    <div class="chart-expanded">
      <div class="chart-canvas-wrap"><div class="chart-expanded-mount"></div></div>
    </div>
  </div>
</div>
```
`.modal-backdrop`/`.modal`/`.modal-wide`/`.modal-head`/`.modal-close`/`.modal-sub` YA existen
(portados en 0019). Nuevos a portar en §6: `.modal-chart`, `.chart-expanded`,
`.chart-canvas-wrap`, `.chart-expanded-mount`.

---

## 5. `chart.js` (MODIFICADO — Dev · §0.2) y `sensor_display_catalog.js` (MODIFICADO)

### 5.1 `chart.js` — width/height opcionales (defaults inalterados)
En `createChart`, cambiar el objeto `uOpts` (líneas 52-56) para leer opts con default:
```js
const uOpts = {
  width: opts.width === undefined ? 400 : opts.width,
  height: opts.height === undefined ? 120 : opts.height,
  series: [{}, { label: opts.label }],
};
```
Y documentar en el typedef `ChartOptions`: `@property {number} [width=400]` /
`@property {number} [height=120]`. Los 6 tests de `web_chart_window.test.ts` NO inspeccionan
`width/height` → siguen verdes. **Tests (opcional, refuerzo):** añadir en ese archivo una
aserción de que `createChart(mount,{width:600,height:300},{uPlotCtor:spy})` pasa
`args[0].width===600` y `args[0].height===300` — NO modificar las 6 aserciones existentes.

### 5.2 `sensor_display_catalog.js` — nombre del evento compartido (fuente única)
Añadir un export (junto a `STORAGE_KEY`/`MAX_WIDGETS`):
```js
/** Evento en `document` que dispara la avanzada tras savePinned; lo escucha home.js. */
export const PINNED_CHANGED_EVENT = 'telemetry:pinnedchanged';
```
No cambia `loadPinned`/`savePinned` ni ningún oráculo de 0019.

---

## 6. `home.js` (MODIFICADO — Dev · §0.3) — escucha la sincronización

**Conservar sin cambios** todos los exports y el wiring actuales (los cubren tests verdes).
Un único añadido dentro de `initTelemetryWidgets` (clausura con `pinned` y `rebuildGrid` ya
definidos):
- Importar `PINNED_CHANGED_EVENT` de `../sensor_display_catalog.js`.
- Registrar (una vez, al final de `initTelemetryWidgets`):
  ```js
  document.addEventListener(PINNED_CHANGED_EVENT, () => { pinned = loadPinned(); rebuildGrid(); });
  ```
- La Home **NO** despacha `PINNED_CHANGED_EVENT` en sus propias mutaciones de modal (ya llama
  `rebuildGrid()` directo) → evita bucle de realimentación. Solo escucha (dirección única
  Avanzada→Home).

**Nota de Review (LESSONS §12):** verificar que `rebuildGrid()` sigue llamando
`destroyCharts()` antes de reconstruir también cuando lo dispara el listener externo — no hay
camino nuevo de fuga (reutiliza el `rebuildGrid` existente).

---

## 7. `public/css/app.css` (MODIFICADO — Dev) — portar del `css/advanced.css` del diseño

Portar **verbatim** (valores exactos ya verificados en el diseño), adaptando SOLO donde la
SPA reutiliza componentes de 0019 en vez del marcado del diseño:
- **Cabecera intra-sección:** `.adv-header` (advanced.css l3), `.adv-header h1` (l10-14),
  `.adv-sub` (l15). (NO portar `.back-link`: la nav la da el topnav.)
- **Filtros:** `.adv-filters` (l17), `.filter-chip`(+`:hover`/`.active`) (l18-24).
- **Lista/fila:** `.sensor-list` (l26), `.sensor-row` (l27-32), `.sensor-info` (l34),
  `.sensor-category-tag` (l35-38), `.sensor-info h3` (l39), `.sensor-viz` (l41),
  `.sensor-expand-btn`(+`:hover`) (l47-53), `.sensor-value`(+`-num`/`small`) (l55-59),
  `.sensor-status` (l60) [opcional], `.sensor-pin-btn`(+`:hover`/`.pinned`/`.pinned:hover`/`:disabled`) (l62-73).
  - **Adaptación de `.sensor-viz`:** el diseño usa `.sensor-canvas`/`.sensor-gauge` propios; la
    SPA reutiliza `.widget-chart` (line, ya estilada en 0019), `.gauge-wrap.small` (gauge, ya
    estilada en 0019) y `.sensor-bitfield` (boolean, ya estilada en 0014). Añadir SOLO un
    encaje de altura para el mini-chart en la fila: `.sensor-viz .widget-chart{height:40px}`
    (o el valor que cuadre con `.sensor-viz{height:40px}`). NO portar `.sensor-canvas`/`.sensor-gauge`
    del diseño (colisionarían con `.sensor-gauge` de `dashboard.js`, ya existente y distinta).
- **Responsive:** `@media (max-width:900px)` (l75-84) y `@media (max-width:520px)` (l85-89),
  adaptando los selectores `.sensor-*` de la fila (mismos nombres). Añadir estos bloques a los
  `@media` existentes o como bloques nuevos — sin scroll horizontal (NF).
- **Modal ampliado:** `.modal.modal-wide.modal-chart` (l92), `.chart-expanded` (l93),
  `.chart-canvas-wrap` (l99-102) y un `.chart-expanded-mount{width:100%;height:240px;display:block}`
  (sustituye a `.chart-canvas-big` — nuestro mount es `<div>` para uPlot, no `<canvas>`).
  **NO** portar `.chart-y-axis`/`.chart-x-axis`/`.chart-canvas-big` (ejes a mano — RF5 los evita).

**Colisión a vigilar:** `.sensor-gauge` existe ya en `app.css` (de `dashboard.js`, una barra
horizontal) y en `advanced.css` (un SVG rotado). **NO portar** la `.sensor-gauge` del diseño;
el gauge de la fila usa `renderGauge` → `.gauge-wrap.small` (0019). Sin colisión.

---

## 8. Archivos a crear/modificar (responsable)

| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/public/js/app.js` | MODIFICADO — `SECTIONS` += `'telemetry-advanced'`; `syncTelemetryAdvanced` (mount/dispose lazy) en hashchange + DOMContentLoaded | Dev |
| `packages/backend/public/index.html` | MODIFICADO — nueva `<section id="telemetry-advanced" class="view">` con `#adv-filters` + `#adv-sensor-list` | Dev |
| `packages/backend/public/js/views/telemetry_advanced.js` | NUEVO — puros (filtro/chips/fila/pin/lista) + `createExpandModal` (seam) + `mountTelemetryAdvanced` (IO) | Dev |
| `packages/backend/public/js/chart.js` | MODIFICADO — `width`/`height` opcionales en `ChartOptions` (defaults 400/120) | Dev |
| `packages/backend/public/js/sensor_display_catalog.js` | MODIFICADO — `export const PINNED_CHANGED_EVENT` | Dev |
| `packages/backend/public/js/views/home.js` | MODIFICADO — listener de `PINNED_CHANGED_EVENT` → `pinned=loadPinned(); rebuildGrid()` (§0.3) | Dev |
| `packages/backend/public/css/app.css` | MODIFICADO — portar `.adv-*`/`.sensor-row`/`.filter-chip`/`.sensor-pin-btn`/modal-chart + responsive | Dev |
| `packages/backend/tests/unit/web_telemetry_advanced_render.test.ts` | NUEVO — `listCategories`, `applyFilter` (CA2), `renderFilterChips`, `pinButtonState`/`renderPinButton`/`syncPinButtons` (CA4), `renderSensorRow`/`buildSensorList` (CA1) | Tests |
| `packages/backend/tests/unit/web_telemetry_advanced_lifecycle.test.ts` | NUEVO — `createExpandModal` no-leak (CA5) + `mountTelemetryAdvanced` mount→dispose (CA6, `createChart`/`readSensor` inyectados, fake timers) | Tests |
| `packages/backend/tests/unit/web_chart_window.test.ts` | OPCIONAL extendido — 1 aserción de `width`/`height` (NO tocar las 6 existentes) | Tests |

**Infra de test (no tocar):** proyecto jest `web` (jsdom) con `tsconfig.jest-web.json`
(`allowJs`+`isolatedModules`); imports desde `../../public/js/...`. Ejecutar por ruta directa:
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent`.
`telemetry_advanced.js` NO tiene `window.addEventListener` de auto-init → seguro de importar
en jsdom. `web_home_render.test.ts`, `web_widgets_grid.test.ts`, `web_gauge.test.ts`,
`web_dashboard_viewmodel.test.ts` y `web_chart_window.test.ts` (sus 6 casos) DEBEN seguir
verdes = CA3/CA7 y no-regresión.

---

## 9. Reparto Tests ↔ Dev (contratos exactos = verde a la primera)

- **Archivos disjuntos:** Tests escribe SOLO en `tests/unit/web_telemetry_advanced_*.test.ts`
  (+ opcional 1 línea en `web_chart_window.test.ts`); Dev SOLO en `public/js/...`,
  `public/css/app.css`, `public/index.html`. Sin solape.
- **Contrato que Tests da por sentado (Dev debe implementar EXACTO):** nombres de export
  (`ALL_CATEGORY`, `PIN_LABELS`, `listCategories`, `applyFilter`, `renderFilterChips`,
  `pinButtonState`, `renderPinButton`, `syncPinButtons`, `renderSensorRow`, `buildSensorList`,
  `createExpandModal`, `mountTelemetryAdvanced`, `TelemetryAdvancedHandle`); textos EXACTOS de
  `PIN_LABELS`; clases DOM EXACTAS (`.sensor-row`, `data-category`, `.widget-chart`,
  `.gauge-wrap`, `.sensor-bitfield`, `.sensor-expand-btn`, `data-expand-key`,
  `.sensor-pin-btn`/`.pinned`, `data-pin-key`, `.filter-chip`/`.active`, `data-category`);
  firma de `createExpandModal(backdrop, { createChart })` y de
  `mountTelemetryAdvanced(root, { createChart, readSensor, intervalMs })`; tamaño del chart del
  modal `{ width: 600, height: 300 }`.
- Tests escribe contra ESTE contrato, no contra código verde; Dev implementa exactamente esta
  forma. Los oráculos de valores están calculados por fórmula/estructura (no ejemplos a mano)
  → sin riesgo de oráculo mal calculado (LESSONS §14).

---

## 10. RF/CA → dónde se verifica

| Req | Verificación |
|---|---|
| RF1 (SECTIONS + section + mount/dispose) | `app.js` + `index.html` (manual-verify navegando `#telemetry-advanced`); mount cubierto por lifecycle test |
| RF2 / CA2 (filtro dinámico) | `listCategories` + `applyFilter` (unit) |
| RF3 / CA1 (filas reutilizando viz) | `renderSensorRow` + `buildSensorList` (unit) |
| RF3/RF4 / CA4 (pin + límite) | `pinButtonState`/`renderPinButton`/`syncPinButtons` (unit) |
| RF4 / CA3 (sync localStorage Home↔Avanzada) | round-trip `savePinned`/`loadPinned` (ya en 0019); DOM live-sync vía `PINNED_CHANGED_EVENT` = **manual-verify** (marcar en la SPEC) |
| RF5 / CA5 (modal reusa chart, sin fugas) | `createExpandModal` no-leak (unit, `createChart` spy) |
| NF lazy / CA6 (dispose al salir) | `mountTelemetryAdvanced` mount→dispose (unit, fake timers) |
| RF6 (tokens 0018) | sin trabajo nuevo (CSS ya migrado); verificación visual manual |
| NF responsive (sin scroll-x) | **verificación manual del usuario** en la matriz de viewports |

CAs que NO se cierran headless (marcar como **verificación manual del usuario** en la SPEC al
mover a completed/): apariencia/responsive (NF), y la reflectividad DOM en vivo de CA3
(el estado compartido en sí sí se testea al nivel localStorage).

---

## 11. Riesgos + mitigación (coste trivial)

1. **Sección ausente de `SECTIONS`/DOM (§0.1)** — sin ella `showSection` no la muestra y
   `currentSection()` cae a `home`. Mitigación: los 3 cambios de RF1 (array + `<section
   class="view">` + `syncTelemetryAdvanced`). Es la trampa principal de RF1.
2. **`chart.js` sin tamaño (§0.2)** — el modal no podría ampliar. Mitigación: `width`/`height`
   opcionales con defaults 400/120 → 6 tests de 0014 intactos, modal a 600×300. Coste: 3 líneas.
3. **Sync Home↔Avanzada sin recargar (§0.3)** — Home montada una sola vez no vería anclajes de
   la avanzada. Mitigación: `PINNED_CHANGED_EVENT` unidireccional (avanzada despacha, Home
   escucha) → sin bucle; Home→Avanzada se resuelve por re-mount fresco. Coste: 1 export + ~2
   líneas en cada vista.
4. **Fuga de instancias uPlot** (LESSONS §12) — filas line + chart del modal. Mitigación:
   `charts.destroy()` en `dispose`; `createExpandModal.open` cierra la previa antes de crear;
   `dispose` llama `expand.close()`. Verificado por CA5 (no-leak) y CA6 (dispose). Review
   apunta a la correctitud de `dispose`/`onTick`/`open`.
5. **Doble mount en hashchange rápido** — el guard `telemetryAdvMounting` + `if
   (telemetryAdvHandle) return` (clon de `syncVehicle3d`) lo evita. `dispose` idempotente
   (flag `disposed`) → re-entrada segura.
6. **Colisión `.sensor-gauge`** (dashboard barra vs. design SVG) — NO portar la del diseño; el
   gauge de la fila usa `renderGauge`→`.gauge-wrap.small` (0019). Sin colisión (§7).
7. **`telemetry_advanced.js` auto-init** — NO debe tener `window.addEventListener
   ('DOMContentLoaded')`: lo monta `app.js` lazy. Si se añadiera, montaría en secciones no
   activas (rompe NF lazy + importa en jsdom con side effects). Marcado explícito (§1.2/§3).
8. **`VIZ_LABEL` importado de `widgets_grid.js`** — reutiliza la etiqueta legible sin duplicar;
   dirección de import única (`telemetry_advanced.js` → `widgets_grid.js`), sin ciclo.

**Sin import circular:** `telemetry_advanced.js` → `{api_client, sensor_catalog,
sensor_display_catalog, gauge, boolean_indicator, chart, polling, widgets_grid}` (todas
dirección única); `home.js` → `sensor_display_catalog.js` (ya existente, solo añade el import
de `PINNED_CHANGED_EVENT`); ningún módulo importa `telemetry_advanced.js` salvo el import
dinámico de `app.js` (no crea ciclo estático).
