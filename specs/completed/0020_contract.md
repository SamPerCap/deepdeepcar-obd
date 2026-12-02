# SPEC 0020: Architecture Contract (Advanced Telemetry · full list + enlarged chart)

Tier M. Pure frontend (`packages/backend/public`). **Orchestration/listing, zero new engine.**
Reuses 100% of the 0019 components (`sensor_display_catalog.js`, `gauge.js`,
`boolean_indicator.js`, `chart.js`), the real catalog (`sensor_catalog.js`), the polling
pattern (`polling.js`) and the 3D viewer's mount/dispose-on-exit pattern (0016, `app.js`
`syncVehicle3d`). Tests work in `tests/`, Dev in `public/`, in parallel, against the
exact contracts of this document.

---

## 0. Scope reconciliation: MUST be read first (4 findings)

### 0.1 The view does NOT exist in `SECTIONS` and there is no `<section>` in the DOM (real FR1)
`app.js:7` defines `const SECTIONS = ['home', 'devices', 'dashboard'];` and `index.html` has
no `<section id="telemetry-advanced">`. The profile dropdown link
(`index.html:120`, `<a href="#telemetry-advanced">`) already exists (0018) but points to a
nonexistent section → today `currentSection()` falls back to `'home'`. FR1 =
**(a)** add `'telemetry-advanced'` to `SECTIONS`; **(b)** add the `<section
id="telemetry-advanced" class="view" ...>` to `index.html`; **(c)** wire lazy mount/dispose
in `app.js` with the same pattern as `syncVehicle3d`. The dropdown link is NOT
touched (it is already there); no `data-nav` is added (it stays outside `.app-nav`, with no `aria-current`;
acceptable, it is a dropdown link, not a main-nav one).

### 0.2 `chart.js` does NOT accept a size → the "Ampliar" modal needs it (FR5 "at a larger size")
`chart.js:52-56` fixes `width:400, height:120` in `uOpts`. FR5 asks for "same component, wider/taller".
**Trivial-cost mitigation (apply up front, CLAUDE.md §4.2):** add OPTIONAL
`width`/`height` to `ChartOptions` with **defaults 400/120**. The 6 tests of
`web_chart_window.test.ts` do NOT inspect `uOpts.width/height` → they stay green with the
defaults. The modal passes `{ width: 600, height: 300 }`. It is the only cross-cutting modification.

### 0.3 Home↔Advanced sync without reload (FR4/AC3) requires touching `home.js`
`home.js:initHomeView` runs **only once** on `DOMContentLoaded` and is NOT re-mounted when
navigating to `#home` (the router only does show/hide). The Home view stays mounted while
`#telemetry-advanced` is active. Therefore a pin made from the advanced view would NOT be
reflected in the Home grid (built with the old `pinned`) without a notification mechanism.

- **`storage` event** does NOT work (it only fires between tabs, not in the same tab).
- **Chosen mechanism (unidirectional, no loops):** the advanced view, after `savePinned`,
  dispatches `new CustomEvent(PINNED_CHANGED_EVENT)` on `document`. `home.js` (always mounted)
  listens to that event and does `pinned = loadPinned(); rebuildGrid();`. Home does NOT dispatch on
  its own mutations (it already calls `rebuildGrid()` directly) → no feedback/loop. The
  advanced view does NOT listen to the event (it re-mounts fresh from `loadPinned()` every time
  it is activated) → single direction Advanced→Home.

This forces listing **`home.js` as MODIFIED** (it was not in the SPEC's "Affected Files";
it is a documented deviation, cost ~3 lines) and **`sensor_display_catalog.js` as
MODIFIED** (adds the shared constant for the event name, single source).

### 0.4 Real categories collapse to 1 (`'Climatización'`): the filter does NOT assume a fixed number
The 3 DIDs in `DISPLAY_META` are all `category:'Climatización'`. `listCategories` produces
`['Todos', 'Climatización']` (2 chips) today; the component is data-driven and grows by itself. The
`applyFilter` tests build rows with synthetic mixed `data-category` to prove that it
discriminates (the real single-category catalog would not prove it).

---

## 1. `app.js` (MODIFIED: Dev · IO/manual-verify)

### 1.1 Register the section (FR1a)
```js
const SECTIONS = ['home', 'devices', 'dashboard', 'telemetry-advanced'];
```

### 1.2 Lazy mount/dispose: EXACT clone of the `syncVehicle3d` pattern (FR1c, NFR "lazy", AC6)
Add next to `vehicle3dHandle`:
```js
/** @type {import('./views/telemetry_advanced.js').TelemetryAdvancedHandle|null} */
let telemetryAdvHandle = null;
/** Guards the async import/mount window against re-entrant double-mounts. */
let telemetryAdvMounting = false;

/**
 * Lazy-mount the advanced telemetry view when its section is active; dispose on
 * leave (poller/charts/listeners freed — AC6). Never lets an exception blank the SPA.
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
Wire it in the TWO existing places (next to `syncVehicle3d`):
- in the `hashchange` handler: `syncTelemetryAdvanced(active);`
- in the `DOMContentLoaded` handler: after `showSection(currentSection())`, add
  `syncTelemetryAdvanced(currentSection());`

**Key decision:** dynamic import → the module is NOT downloaded until the first visit
(real lazy). `telemetry_advanced.js` therefore does **NOT** self-initialize on `DOMContentLoaded`
(unlike `home.js`/`dashboard.js`); `app.js` mounts it, just like `vehicle_3d.js`.

---

## 2. `index.html` (MODIFIED: Dev)

Add a new `<section>` inside `<main class="app-main">`, after `#dashboard`
(line ~192), as the last `.view`:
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
- `class="view"` is MANDATORY: `showSection` (`app.js:65`) does `section.hidden =
  section.id !== id` iterating over `.view`.
- The two containers (`#adv-filters`, `#adv-sensor-list`) are filled by
  `mountTelemetryAdvanced`; they are cleared in `dispose`.
- Do **NOT** add `<script src=".../telemetry-advanced.js">` (the view is imported by `app.js`
  dynamically; it is not an entry script). Do **NOT** add the modal here: it is injected by
  `mountTelemetryAdvanced` into `document.body` and removed in `dispose` (§4).
- The `<title>` and the header/topnav are NOT touched.

---

## 3. `public/js/views/telemetry_advanced.js` (NEW: Dev)

Module with **pure** render (unit-test) + a **modal seam** (unit-test) + the **IO wiring**
`mountTelemetryAdvanced` (manual-verify + 1 lifecycle test). WITHOUT any
`window.addEventListener` auto-init. Uses the helper `el(tag,cls,text)` (copy the same one from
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
import { VIZ_LABEL } from './widgets_grid.js';   // reuses the readable label of vizKind
```

### 3.1 Text constants (exact oracles: Tests)
```js
/** Chip/state of the "no category" filter (shows everything). */
export const ALL_CATEGORY = 'Todos';

/** EXACT labels of the pin button per state (FR3). */
export const PIN_LABELS = Object.freeze({
  pinned: 'Anclado ✓',
  available: 'Anclar a inicio',
  limit: 'Límite alcanzado',
});
```

### 3.2 Category filter (FR2 · AC2): PURE

```js
/**
 * Catalog categories in order of appearance, preceded by ALL_CATEGORY.
 * OCP: derived from the real catalog, no fixed list. DIDs without meta are ignored.
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @returns {string[]}  e.g. ['Todos','Climatización']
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
 * Shows/hides rows of the container by category. A row matches if
 * category===ALL_CATEGORY or row.dataset.category===category. Sets row.hidden.
 * PURE with respect to globals (DOM-in). (AC2)
 * @param {HTMLElement} listEl  - container with .sensor-row[data-category] rows
 * @param {string} category
 * @returns {number} number of visible rows after applying.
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

**AC2 oracles (Tests):** manually build a `<div>` with 3 `.sensor-row` (`data-category`
= `'A'`,`'A'`,`'B'`). `applyFilter(div,'Todos')===3` and none `hidden`.
`applyFilter(div,'A')===2` (the `'B'` one with `hidden===true`). `applyFilter(div,'Z')===0`
(all `hidden`). Also on the real `buildSensorList(...)`: `applyFilter(list,'Climatización')`
=== 3 (all), `applyFilter(list,'Otra')` === 0.

### 3.3 Filter chips (pure render)

```js
/**
 * Container of filter chips. The chip whose `data-category===active` carries `.active`.
 * Click wiring in mountTelemetryAdvanced (delegation).
 * @param {string[]} categories  - output of listCategories
 * @param {string} active
 * @returns {HTMLElement} <div class="adv-filters"> of <button class="filter-chip" data-category>…
 */
export function renderFilterChips(categories, active) { … }
```
Each chip: `<button class="filter-chip{ active? ' active':''}" type="button"
data-category="{cat}">{cat}</button>`. **Oracle (Tests):** `renderFilterChips(['Todos','Climatización'],'Todos')`
→ `querySelectorAll('.filter-chip').length===2`; the `[data-category="Todos"]` has
`.active`, the other does not.

### 3.4 Pin button (FR3 · AC4): PURE

```js
/**
 * State of a DID's pin button according to the pinned set.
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
 * Pin/unpin button. `pinned` → class `.pinned` (enabled, allows unpinning);
 * `limit` → DISABLED; `available` → enabled. Data-hook `data-pin-key` for delegation.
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
 * Recomputes IN-PLACE the state of all `[data-pin-key]` buttons under `container`
 * (class + textContent + disabled) without recreating rows or touching the charts. Called after
 * every pin/unpin (pinning can turn the others to 'limit'). PURE (DOM-in).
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

**AC4 oracles (Tests):**
- `pinButtonState('IDE00193', ['IDE00193','IDE00201','IDE00202'])==='pinned'`.
- `pinButtonState('IDE00193', ['IDE00201','IDE00202'])==='available'` (2/3, there is room).
- With 3 pinned and a fictitious unpinned DID: `pinButtonState('IDE99999', ['IDE00193','IDE00201','IDE00202'])==='limit'`.
- `renderPinButton('x','limit').disabled===true` and `.textContent==='Límite alcanzado'`;
  `renderPinButton('x','available').textContent==='Anclar a inicio'` and `disabled===false`;
  `renderPinButton('x','pinned')` has class `pinned`, `.textContent==='Anclado ✓'`,
  `disabled===false` (allows unpinning).
- `syncPinButtons`: after building a list and pinning up to 3, all remaining `available`
  buttons turn to `limit` (disabled) and the pinned one to `pinned`.

### 3.5 Sensor row (FR3 · AC1): PURE, reuses viz from 0019

```js
/**
 * Row of one sensor. Reuses WITHOUT duplicating: line → <div class="widget-chart"> (uPlot mount)
 * + Ampliar button; gauge → renderGauge(meta,value); boolean → renderBooleanIndicator.
 * value=null = no-data state (real: backend 503 without hardware). Data via textContent.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-row" data-did data-category>
 */
export function renderSensorRow(meta, value, pinned) { … }
```
EXACT DOM structure:
```
<div class="sensor-row" data-did="{meta.did}" data-category="{meta.category}">
  <div class="sensor-info">
    <span class="sensor-category-tag">{meta.category}</span>
    <h3>{meta.name}</h3>
  </div>
  <div class="sensor-viz">
    <!-- line: -->   <div class="widget-chart" data-did="{meta.did}"></div>
                     <button class="sensor-expand-btn" type="button" data-expand-key="{meta.did}" aria-label="Ampliar">{EXPAND_SVG}</button>
    <!-- gauge: -->  {renderGauge(meta, value)}          (produces .gauge-wrap.small)
    <!-- boolean: --> {renderBooleanIndicator(value != null && value !== 0)}
  </div>
  <div class="sensor-value">
    <!-- line/gauge: --> <span class="sensor-value-num mono"><b>{value|—}</b><small>{meta.unit}</small></span>
    <!-- boolean: -->    <span class="sensor-value-num mono"><b>—</b></span>   (no unit; ON/OFF lives in the viz)
  </div>
  {renderPinButton(meta.did, pinButtonState(meta.did, pinned))}
</div>
```
- The "Ampliar" button (`data-expand-key`) is ONLY emitted for `vizKind==='line'` (FR5).
- `.widget-chart` is a `<div>` (uPlot mount), **never** a hand-made `<canvas>` (AC5).
- For line/gauge the initial value is `—` (no-data); the poller updates it.

```js
/**
 * Full list: one row per catalog DID, in order. DIDs without meta are omitted. (AC1)
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-list" id="adv-sensor-list">
 */
export function buildSensorList(dids, resolve, pinned) { … }
```
**AC1 oracle (Tests):** `buildSensorList(SENSOR_CATALOG.map(s=>s.did), getDisplayMeta,
['IDE00193'])`: `querySelectorAll('.sensor-row').length===3`; each row has
`data-category==='Climatización'`; the `IDE00201` row (line) has `.widget-chart` and
`[data-expand-key]`; `IDE00193` (gauge) has `.gauge-wrap`; `IDE00202` (boolean) has
`.sensor-bitfield`; the `IDE00193` button is `pinned` (`Anclado ✓`), the other two
`available` (`Anclar a inicio`).

### 3.6 "Ampliar" modal seam (FR5 · AC5): unit-testable FACTORY

```js
/**
 * @typedef {Object} ExpandModal
 * @property {(meta:import('../sensor_display_catalog.js').ResolvedMeta)=>void} open
 * @property {()=>void} close
 * @property {(ts:number,value:number)=>void} push   - feeds the chart if open.
 * @property {()=>(string|null)} currentDid
 * @property {()=>boolean} isOpen
 */

/**
 * Controller of the enlarged chart modal. Mounts ONE createChart instance at a larger
 * size (width 600 / height 300) on open and DESTROYS it on close. `open` defensively
 * closes any previous instance → at most 1 live chart; no leaks on repeated
 * openings (same verification pattern as 0016 AC3). createChart is injectable.
 * @param {HTMLElement} backdrop  - the #adv-chart-backdrop (§4)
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
    close();                                   // destroys any previous one (no leak)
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

**AC5 oracles (Tests, `createChart` spy):**
```js
const destroy = jest.fn();
const spy = jest.fn(() => ({ push: jest.fn(), reset: jest.fn(), destroy, size: () => 0 }));
const backdrop = /* DOM of §4 built in jsdom */;
const modal = createExpandModal(backdrop, { createChart: spy });
const meta = getDisplayMeta('IDE00201');
modal.open(meta); modal.close();
modal.open(meta); modal.close();
modal.open(meta); modal.close();
expect(spy).toHaveBeenCalledTimes(3);                       // one instance per opening
expect(destroy).toHaveBeenCalledTimes(3);                   // destroyed on every close → no accumulation
expect(spy.mock.calls[0][1]).toEqual(expect.objectContaining({ label: 'Corriente N280 Compresor', width: 600, height: 300 }));
expect(modal.isOpen()).toBe(false);
```
(Verifies: it mounts `createChart`/uPlot, not hand drawing, and does not leak instances between
openings.)

### 3.7 IO wiring: `mountTelemetryAdvanced` (AC3/AC4/AC6 · manual-verify + 1 lifecycle test)

```js
/**
 * @typedef {Object} TelemetryAdvancedHandle
 * @property {() => void} dispose - stops the poller, destroys charts (rows + modal), removes
 *   listeners, removes the modal from the body and clears the section. Idempotent. (AC6)
 */

/**
 * Mounts the advanced view in `root` (#telemetry-advanced): filter chips + row list
 * + line charts + a single poller + "Ampliar" modal. IO/side-effecting. Returns a handle
 * with dispose() (0016 pattern). Injectable deps for headless test.
 * @param {HTMLElement} root
 * @param {{ createChart?: typeof createChart, readSensor?: typeof api.readSensor,
 *          intervalMs?: number }} [deps]
 * @returns {TelemetryAdvancedHandle}
 */
export function mountTelemetryAdvanced(root, deps = {}) { … }
```

**EXACT behavior of `mountTelemetryAdvanced` (Dev):**
- `const make = deps.createChart || createChart;` `const read = deps.readSensor || api.readSensor;`
- `const dids = SENSOR_CATALOG.map((s) => s.did);`
- `let pinned = loadPinned();`  (mutable state in the closure)
- **Filter:** `const categories = listCategories(dids, getDisplayMeta);` `let activeCat = ALL_CATEGORY;`
  Fill `#adv-filters` with `renderFilterChips(categories, activeCat)`.
- **List:** fill `#adv-sensor-list` with the rows from `buildSensorList(dids, getDisplayMeta, pinned)`.
  (Build the list and `filtersEl.replaceChildren(...)` / `listEl.replaceChildren(...)`; the
  containers ALREADY exist in `index.html`.)
- **Line charts (`charts = new Map()`):** for each DID with `vizKind==='line'`, locate its
  `.widget-chart[data-did]` and `charts.set(did, mountLine(mount, meta))` where
  `mountLine(el, meta) => make(el, { label: meta.name })`. (Same seam as 0019
  `mountLineWidget`, but with an injectable `make`.)
- **Modal:** `const backdrop = ensureExpandModal();` `const expand = createExpandModal(backdrop, { createChart: make });`
- **Single poller** (`createPoller({ intervalMs: deps.intervalMs ?? 2000, onTick })`):
  `onTick` for each DID: `try { applyReading(meta, (await read(did)).value); } catch { /* keep no-data */ }`.
  `applyReading`:
    - line → `charts.get(did)?.push(Date.now(), value)`; update the row's `.sensor-value-num b`.textContent
      ; if `expand.currentDid()===did` → `expand.push(Date.now(), value)`.
    - gauge → `row.querySelector('.gauge-wrap')?.replaceWith(renderGauge(meta, value))`.
    - boolean → `row.querySelector('.sensor-bitfield')?.replaceWith(renderBooleanIndicator(value !== 0))`.
  Errors/503 leave the row in no-data (they do not break the loop), same as `dashboard.js:onTick`.
- **Listeners (keep refs to remove them in dispose):**
  - `#adv-filters` click (delegation `[data-category]`): set `activeCat`, update `.active`
    on the chips (or re-`renderFilterChips`), `applyFilter(listEl, activeCat)`.
  - `#adv-sensor-list` click (delegation):
    - `[data-pin-key]` → **toggle**: if `pinned.includes(did)` → `splice` (unpin); otherwise, if
      `pinned.length < MAX_WIDGETS` → `push` (pin); otherwise (`limit`) → no-op. Then
      `savePinned(pinned)`; `syncPinButtons(listEl, pinned)`; **`document.dispatchEvent(new
      CustomEvent(PINNED_CHANGED_EVENT))`** (syncs Home, §0.3). Respect `activeCat`:
      re-applying `applyFilter(listEl, activeCat)` is not needed (toggle does not change categories).
    - `[data-expand-key]` → `expand.open(getDisplayMeta(did))`.
  - `#adv-chart-close` click and click on `backdrop` (target===backdrop) → `expand.close()`.
- **`dispose()` (idempotent, AC6):**
  ```
  poller.stop();
  for (const c of charts.values()) c.destroy();  charts.clear();
  expand.close();                                  // destroys the modal's chart
  remove the added listeners (filters/list/close/backdrop);
  backdrop.remove();                               // removes the modal from the body
  filtersEl.replaceChildren(); listEl.replaceChildren();  // clears the section
  ```
  Keep a `disposed` flag to make it idempotent (like `vehicle_3d.js`).

`ensureExpandModal()` (private): if `#adv-chart-backdrop` already exists it returns it; otherwise it creates the
DOM of §4 in `document.body` (once) and returns it. `dispose` removes it → re-mount
recreates it clean.

**AC6 oracle (lifecycle test, headless):**
```js
jest.useFakeTimers();
const destroy = jest.fn();
const make = jest.fn(() => ({ push: jest.fn(), reset: jest.fn(), destroy, size: () => 0 }));
const read = jest.fn(() => Promise.reject(new Error('503')));  // no hardware
// root = <section> with #adv-filters + #adv-sensor-list in jsdom
const handle = mountTelemetryAdvanced(root, { createChart: make, readSensor: read, intervalMs: 1000 });
expect(root.querySelectorAll('.sensor-row').length).toBe(3);   // painted (AC1 via mount)
expect(make).toHaveBeenCalledTimes(1);                         // 1 line chart (IDE00201)
handle.dispose();
expect(destroy).toHaveBeenCalledTimes(1);                      // the row's chart destroyed
expect(document.getElementById('adv-chart-backdrop')).toBeNull(); // modal removed
read.mockClear();
jest.advanceTimersByTime(3000);
expect(read).not.toHaveBeenCalled();                           // poller stopped (no leaks)
expect(() => handle.dispose()).not.toThrow();                  // idempotent
```
(Verifies mount→unmount without leaking charts/timers; safe re-mount thanks to the `disposed` flag.)

---

## 4. "Ampliar" modal: DOM injected into `document.body` (Dev, inside `ensureExpandModal`)

Reuses `chart.js`/uPlot; does **NOT** reproduce the design's hand-made X/Y axes (FR5). No
manual `.chart-y-axis`/`.chart-x-axis`/`<canvas>`; a mount `<div>` for uPlot.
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
`.modal-backdrop`/`.modal`/`.modal-wide`/`.modal-head`/`.modal-close`/`.modal-sub` ALREADY exist
(ported in 0019). New ones to port in §6: `.modal-chart`, `.chart-expanded`,
`.chart-canvas-wrap`, `.chart-expanded-mount`.

---

## 5. `chart.js` (MODIFIED: Dev · §0.2) and `sensor_display_catalog.js` (MODIFIED)

### 5.1 `chart.js`: optional width/height (defaults unchanged)
In `createChart`, change the `uOpts` object (lines 52-56) to read opts with a default:
```js
const uOpts = {
  width: opts.width === undefined ? 400 : opts.width,
  height: opts.height === undefined ? 120 : opts.height,
  series: [{}, { label: opts.label }],
};
```
And document in the `ChartOptions` typedef: `@property {number} [width=400]` /
`@property {number} [height=120]`. The 6 tests of `web_chart_window.test.ts` do NOT inspect
`width/height` → they stay green. **Tests (optional, reinforcement):** add in that file an
assertion that `createChart(mount,{width:600,height:300},{uPlotCtor:spy})` passes
`args[0].width===600` and `args[0].height===300`; do NOT modify the 6 existing assertions.

### 5.2 `sensor_display_catalog.js`: shared event name (single source)
Add an export (next to `STORAGE_KEY`/`MAX_WIDGETS`):
```js
/** Event on `document` dispatched by the advanced view after savePinned; home.js listens to it. */
export const PINNED_CHANGED_EVENT = 'telemetry:pinnedchanged';
```
It does not change `loadPinned`/`savePinned` nor any 0019 oracle.

---

## 6. `home.js` (MODIFIED: Dev · §0.3): listens to the sync

**Keep unchanged** all current exports and wiring (covered by green tests).
A single addition inside `initTelemetryWidgets` (closure with `pinned` and `rebuildGrid` already
defined):
- Import `PINNED_CHANGED_EVENT` from `../sensor_display_catalog.js`.
- Register (once, at the end of `initTelemetryWidgets`):
  ```js
  document.addEventListener(PINNED_CHANGED_EVENT, () => { pinned = loadPinned(); rebuildGrid(); });
  ```
- Home does **NOT** dispatch `PINNED_CHANGED_EVENT` on its own modal mutations (it already calls
  `rebuildGrid()` directly) → avoids a feedback loop. It only listens (single direction
  Advanced→Home).

**Review note (LESSONS §12):** verify that `rebuildGrid()` still calls
`destroyCharts()` before rebuilding also when triggered by the external listener; there is no
new leak path (it reuses the existing `rebuildGrid`).

---

## 7. `public/css/app.css` (MODIFIED: Dev): port from the design's `css/advanced.css`

Port **verbatim** (exact values already verified in the design), adapting ONLY where the
SPA reuses 0019 components instead of the design's markup:
- **Intra-section header:** `.adv-header` (advanced.css l3), `.adv-header h1` (l10-14),
  `.adv-sub` (l15). (Do NOT port `.back-link`: navigation is provided by the topnav.)
- **Filters:** `.adv-filters` (l17), `.filter-chip`(+`:hover`/`.active`) (l18-24).
- **List/row:** `.sensor-list` (l26), `.sensor-row` (l27-32), `.sensor-info` (l34),
  `.sensor-category-tag` (l35-38), `.sensor-info h3` (l39), `.sensor-viz` (l41),
  `.sensor-expand-btn`(+`:hover`) (l47-53), `.sensor-value`(+`-num`/`small`) (l55-59),
  `.sensor-status` (l60) [optional], `.sensor-pin-btn`(+`:hover`/`.pinned`/`.pinned:hover`/`:disabled`) (l62-73).
  - **`.sensor-viz` adaptation:** the design uses its own `.sensor-canvas`/`.sensor-gauge`; the
    SPA reuses `.widget-chart` (line, already styled in 0019), `.gauge-wrap.small` (gauge, already
    styled in 0019) and `.sensor-bitfield` (boolean, already styled in 0014). Add ONLY a
    height fit for the mini-chart in the row: `.sensor-viz .widget-chart{height:40px}`
    (or the value that matches `.sensor-viz{height:40px}`). Do NOT port `.sensor-canvas`/`.sensor-gauge`
    from the design (they would collide with `dashboard.js`'s `.sensor-gauge`, already existing and different).
- **Responsive:** `@media (max-width:900px)` (l75-84) and `@media (max-width:520px)` (l85-89),
  adapting the row's `.sensor-*` selectors (same names). Add these blocks to the
  existing `@media` or as new blocks, with no horizontal scroll (NFR).
- **Enlarged modal:** `.modal.modal-wide.modal-chart` (l92), `.chart-expanded` (l93),
  `.chart-canvas-wrap` (l99-102) and a `.chart-expanded-mount{width:100%;height:240px;display:block}`
  (replaces `.chart-canvas-big`; our mount is a `<div>` for uPlot, not a `<canvas>`).
  Do **NOT** port `.chart-y-axis`/`.chart-x-axis`/`.chart-canvas-big` (hand-made axes; FR5 avoids them).

**Collision to watch:** `.sensor-gauge` already exists in `app.css` (from `dashboard.js`, a horizontal
bar) and in `advanced.css` (a rotated SVG). **Do NOT port** the design's `.sensor-gauge`;
the row's gauge uses `renderGauge` → `.gauge-wrap.small` (0019). No collision.

---

## 8. Files to create/modify (owner)

| File | Action | Owner |
|---|---|---|
| `packages/backend/public/js/app.js` | MODIFIED: `SECTIONS` += `'telemetry-advanced'`; `syncTelemetryAdvanced` (lazy mount/dispose) in hashchange + DOMContentLoaded | Dev |
| `packages/backend/public/index.html` | MODIFIED: new `<section id="telemetry-advanced" class="view">` with `#adv-filters` + `#adv-sensor-list` | Dev |
| `packages/backend/public/js/views/telemetry_advanced.js` | NEW: pure functions (filter/chips/row/pin/list) + `createExpandModal` (seam) + `mountTelemetryAdvanced` (IO) | Dev |
| `packages/backend/public/js/chart.js` | MODIFIED: optional `width`/`height` in `ChartOptions` (defaults 400/120) | Dev |
| `packages/backend/public/js/sensor_display_catalog.js` | MODIFIED: `export const PINNED_CHANGED_EVENT` | Dev |
| `packages/backend/public/js/views/home.js` | MODIFIED: `PINNED_CHANGED_EVENT` listener → `pinned=loadPinned(); rebuildGrid()` (§0.3) | Dev |
| `packages/backend/public/css/app.css` | MODIFIED: port `.adv-*`/`.sensor-row`/`.filter-chip`/`.sensor-pin-btn`/modal-chart + responsive | Dev |
| `packages/backend/tests/unit/web_telemetry_advanced_render.test.ts` | NEW: `listCategories`, `applyFilter` (AC2), `renderFilterChips`, `pinButtonState`/`renderPinButton`/`syncPinButtons` (AC4), `renderSensorRow`/`buildSensorList` (AC1) | Tests |
| `packages/backend/tests/unit/web_telemetry_advanced_lifecycle.test.ts` | NEW: `createExpandModal` no-leak (AC5) + `mountTelemetryAdvanced` mount→dispose (AC6, `createChart`/`readSensor` injected, fake timers) | Tests |
| `packages/backend/tests/unit/web_chart_window.test.ts` | OPTIONAL extended: 1 `width`/`height` assertion (do NOT touch the 6 existing ones) | Tests |

**Test infra (do not touch):** jest project `web` (jsdom) with `tsconfig.jest-web.json`
(`allowJs`+`isolatedModules`); imports from `../../public/js/...`. Run by direct path:
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent`.
`telemetry_advanced.js` has NO auto-init `window.addEventListener` → safe to import
in jsdom. `web_home_render.test.ts`, `web_widgets_grid.test.ts`, `web_gauge.test.ts`,
`web_dashboard_viewmodel.test.ts` and `web_chart_window.test.ts` (its 6 cases) MUST stay
green = AC3/AC7 and non-regression.

---

## 9. Tests ↔ Dev split (exact contracts = green on the first try)

- **Disjoint files:** Tests writes ONLY in `tests/unit/web_telemetry_advanced_*.test.ts`
  (+ optionally 1 line in `web_chart_window.test.ts`); Dev ONLY in `public/js/...`,
  `public/css/app.css`, `public/index.html`. No overlap.
- **Contract that Tests takes for granted (Dev must implement EXACTLY):** export names
  (`ALL_CATEGORY`, `PIN_LABELS`, `listCategories`, `applyFilter`, `renderFilterChips`,
  `pinButtonState`, `renderPinButton`, `syncPinButtons`, `renderSensorRow`, `buildSensorList`,
  `createExpandModal`, `mountTelemetryAdvanced`, `TelemetryAdvancedHandle`); EXACT texts of
  `PIN_LABELS`; EXACT DOM classes (`.sensor-row`, `data-category`, `.widget-chart`,
  `.gauge-wrap`, `.sensor-bitfield`, `.sensor-expand-btn`, `data-expand-key`,
  `.sensor-pin-btn`/`.pinned`, `data-pin-key`, `.filter-chip`/`.active`, `data-category`);
  signature of `createExpandModal(backdrop, { createChart })` and of
  `mountTelemetryAdvanced(root, { createChart, readSensor, intervalMs })`; modal chart size
  `{ width: 600, height: 300 }`.
- Tests writes against THIS contract, not against green code; Dev implements exactly this
  shape. The value oracles are computed by formula/structure (not hand-made examples)
  → no risk of a wrongly computed oracle (LESSONS §14).

---

## 10. FR/AC → where it is verified

| Req | Verification |
|---|---|
| FR1 (SECTIONS + section + mount/dispose) | `app.js` + `index.html` (manual-verify navigating to `#telemetry-advanced`); mount covered by the lifecycle test |
| FR2 / AC2 (dynamic filter) | `listCategories` + `applyFilter` (unit) |
| FR3 / AC1 (rows reusing viz) | `renderSensorRow` + `buildSensorList` (unit) |
| FR3/FR4 / AC4 (pin + limit) | `pinButtonState`/`renderPinButton`/`syncPinButtons` (unit) |
| FR4 / AC3 (localStorage sync Home↔Advanced) | `savePinned`/`loadPinned` round-trip (already in 0019); live DOM sync via `PINNED_CHANGED_EVENT` = **manual-verify** (mark in the SPEC) |
| FR5 / AC5 (modal reuses chart, no leaks) | `createExpandModal` no-leak (unit, `createChart` spy) |
| NFR lazy / AC6 (dispose on exit) | `mountTelemetryAdvanced` mount→dispose (unit, fake timers) |
| FR6 (tokens 0018) | no new work (CSS already migrated); manual visual verification |
| NFR responsive (no horizontal scroll) | **manual user verification** across the viewport matrix |

ACs that are NOT closed headless (mark as **manual user verification** in the SPEC when
moving to completed/): appearance/responsive (NFR), and the live DOM reflectivity of AC3
(the shared state itself is tested at the localStorage level).

---

## 11. Risks + mitigation (trivial cost)

1. **Section absent from `SECTIONS`/DOM (§0.1)**: without it `showSection` does not show it and
   `currentSection()` falls back to `home`. Mitigation: the 3 FR1 changes (array + `<section
   class="view">` + `syncTelemetryAdvanced`). It is the main trap of FR1.
2. **`chart.js` without size (§0.2)**: the modal could not enlarge. Mitigation: optional `width`/`height`
   with defaults 400/120 → 6 tests of 0014 intact, modal at 600×300. Cost: 3 lines.
3. **Home↔Advanced sync without reload (§0.3)**: Home mounted only once would not see pins from
   the advanced view. Mitigation: unidirectional `PINNED_CHANGED_EVENT` (advanced dispatches, Home
   listens) → no loop; Home→Advanced is solved by a fresh re-mount. Cost: 1 export + ~2
   lines in each view.
4. **uPlot instance leak** (LESSONS §12): line rows + modal chart. Mitigation:
   `charts.destroy()` in `dispose`; `createExpandModal.open` closes the previous one before creating;
   `dispose` calls `expand.close()`. Verified by AC5 (no-leak) and AC6 (dispose). Review
   targets the correctness of `dispose`/`onTick`/`open`.
5. **Double mount on rapid hashchange**: the `telemetryAdvMounting` guard + `if
   (telemetryAdvHandle) return` (clone of `syncVehicle3d`) prevents it. Idempotent `dispose`
   (`disposed` flag) → safe re-entry.
6. **`.sensor-gauge` collision** (dashboard bar vs. design SVG): do NOT port the design's; the
   row's gauge uses `renderGauge`→`.gauge-wrap.small` (0019). No collision (§7).
7. **`telemetry_advanced.js` auto-init**: it must NOT have `window.addEventListener
   ('DOMContentLoaded')`: `app.js` mounts it lazily. If it were added, it would mount in non-active
   sections (breaks NFR lazy + imports in jsdom with side effects). Explicitly marked (§1.2/§3).
8. **`VIZ_LABEL` imported from `widgets_grid.js`**: reuses the readable label without duplicating;
   single import direction (`telemetry_advanced.js` → `widgets_grid.js`), no cycle.

**No circular import:** `telemetry_advanced.js` → `{api_client, sensor_catalog,
sensor_display_catalog, gauge, boolean_indicator, chart, polling, widgets_grid}` (all
single direction); `home.js` → `sensor_display_catalog.js` (already existing, only adds the import
of `PINNED_CHANGED_EVENT`); no module imports `telemetry_advanced.js` except the dynamic import
in `app.js` (it does not create a static cycle).
