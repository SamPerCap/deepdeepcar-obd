# SPEC 0019 — Architecture Contract (Pinnable telemetry widgets · Home grid)

Tier M. Pure front (`packages/backend/public`). Reuses `chart.js`/`uplot` (0014), the
polling pattern (`polling.js`), the real 3-sensor catalog (`sensor_catalog.js`) and
the Home shell (0018). Tests work in `tests/`, Dev in `public/`, in parallel, against
the exact contracts of this document.

---

## 0. Scope reconciliation — MUST be read first (2 findings)

### 0.1 `BooleanIndicator` does NOT exist in the web (clash FR1/FR3 ↔ reality)
The SPEC says "boolean → already has `BooleanIndicator`, SPEC 0008 AC5 — reuse, do not
duplicate". **`BooleanIndicator` is a React Native component of `packages/mobile`
(`src/components/BooleanIndicator.tsx`); it is not importable from `public/js`.** The
existing web equivalent is the inline `.sensor-bitfield` block inside
`dashboard.js:renderSensorCard` (lines 126-131), whose exact output is asserted by
`web_dashboard_viewmodel.test.ts:158-173` (`.sensor-bitfield.sensor-bitfield--on`,
`data-on="true"`, `textContent==='ON'`).

**Resolution (honors "do not duplicate"):** extract that block into a new pure module
`public/js/boolean_indicator.js` with `renderBooleanIndicator(on)` that produces
**byte-identical output**, and make **both** `dashboard.js` **and** the widget consume it. The
extraction is a pure refactor of trivial cost → the dashboard tests stay
green (AC7). It is the trivial-cost mitigation that CLAUDE.md §4.2 mandates applying up front.

### 0.2 `vizKind: 'gauge'` is a PRESENTATION override over the domain `kind`
In `sensor_catalog.js` the real `kind`s are: `IDE00193`=LINEAR, `IDE00201`=LINEAR,
`IDE00202`=BITFIELD. The `vizKind` of the display catalog (FR1) is a presentation layer
**on top of** the `kind`: `IDE00193` (domain LINEAR) is **presented** as a
gauge. It does not change the domain nor the backend DTO; only how it is painted.

### 0.3 Deviations from the SPEC's file plan (SRP)
- The SPEC planned "grid + modal in `home.js`". It is split into a `widgets_grid.js` module
  (pure render + testable seams) for SRP and so as not to bloat `home.js` (already 527 lines).
  `home.js` only orchestrates (IO). This does NOT change which agents run, only the
  distribution of files.
- `boolean_indicator.js` (new) and `dashboard.js` (modified, pure extraction) are added,
  not planned in the SPEC. Justification: §0.1.
- `index.html` is NOT touched: the new modules are imported by `home.js`/`dashboard.js`
  (they are not entry-scripts), and the modal is injected by `home.js` into the DOM. The CSS for
  widget/gauge/modal/toast (which 0018 explicitly left unported) is ported now →
  `app.css` MODIFIED.

---

## 1. `public/js/sensor_display_catalog.js` (NEW — Dev)

Pure module, **without** `window.addEventListener` (it is a lib, not an entry-script). Presentation
metadata + pin persistence. `unit`/`name`/`kind` are NOT duplicated: they are read from
`sensor_catalog.js` (single source) via `getSensor`.

```js
import { getSensor } from './sensor_catalog.js';

/**
 * @typedef {Object} DisplayMeta
 * @property {string} category
 * @property {'line'|'gauge'|'boolean'} vizKind
 * @property {number} decimals
 * @property {number|null} max               - gauge ceiling (null for line/boolean).
 * @property {ReadonlyArray<GaugeThreshold>|null} thresholds - gauge only; null otherwise.
 */
/**
 * @typedef {Object} GaugeThreshold
 * @property {number} [limit]                 - absent on the last one (catch-all).
 * @property {'ok'|'warn'|'danger'} state
 * @property {string} text
 */
/**
 * DisplayMeta + domain fields already merged (what render/grid consume).
 * @typedef {DisplayMeta & { did:string, name:string, unit:string,
 *   kind:'LINEAR'|'BITFIELD' }} ResolvedMeta
 */

/**
 * Presentation metadata per real DID. The 3 DIDs of sensor_catalog.js.
 * The gauge thresholds are PRESENTATION DEFAULTS (not normative domain limits).
 * @type {Readonly<Record<string, DisplayMeta>>}
 */
export const DISPLAY_META = Object.freeze({
  IDE00193: Object.freeze({
    category: 'Climatización',
    vizKind: 'gauge',
    decimals: 1,
    max: 30,
    thresholds: Object.freeze([
      Object.freeze({ limit: 18, state: 'ok', text: 'Normal' }),
      Object.freeze({ limit: 25, state: 'warn', text: 'Elevada' }),
      Object.freeze({ state: 'danger', text: 'Crítica' }),
    ]),
  }),
  IDE00201: Object.freeze({
    category: 'Climatización',
    vizKind: 'line',
    decimals: 0,
    max: null,
    thresholds: null,
  }),
  IDE00202: Object.freeze({
    category: 'Climatización',
    vizKind: 'boolean',
    decimals: 0,
    max: null,
    thresholds: null,
  }),
});

export const MAX_WIDGETS = 3;
export const STORAGE_KEY = 'deepdeepcar:telemetryWidgets';
/** Default = the 3 real DIDs, in catalog order. */
export const DEFAULT_PINNED = Object.freeze(['IDE00193', 'IDE00201', 'IDE00202']);

/**
 * DisplayMeta merged with the domain fields (name/unit/kind) of sensor_catalog.
 * @param {string} did
 * @returns {ResolvedMeta|undefined} undefined if the DID does not exist in either of the two.
 */
export function getDisplayMeta(did) {
  const meta = DISPLAY_META[did];
  const entry = getSensor(did);
  if (!meta || !entry) return undefined;
  return { did, name: entry.name, unit: entry.unit, kind: entry.kind, ...meta };
}

/**
 * Persisted pinned DIDs. Empty/unreadable localStorage → DEFAULT_PINNED. Filters DIDs
 * that no longer exist in DISPLAY_META; if empty after filtering → DEFAULT_PINNED. Trims
 * to MAX_WIDGETS. Never throws. (AC1)
 * @returns {string[]}
 */
export function loadPinned() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      const valid = saved.filter((k) => typeof k === 'string' && DISPLAY_META[k]);
      if (valid.length) return valid.slice(0, MAX_WIDGETS);
    }
  } catch (_) { /* localStorage disabled/corrupt → default */ }
  return DEFAULT_PINNED.slice();
}

/**
 * Persists the array of pinned DIDs as JSON. Never throws (try/catch). (AC5)
 * @param {string[]} pinned
 * @returns {void}
 */
export function savePinned(pinned) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned)); } catch (_) { /* no-op */ }
}
```

**AC1 oracles (Tests):**
- empty `localStorage` → `loadPinned()` === `['IDE00193','IDE00201','IDE00202']`.
- `setItem(STORAGE_KEY, '["IDE00193","IDE99999"]')` → `loadPinned()` === `['IDE00193']`
  (filters the non-existent one, does not throw).
- `setItem(STORAGE_KEY, '["IDE99999"]')` → `loadPinned()` === default (all filtered).
- `setItem(STORAGE_KEY, 'no-json{')` → `loadPinned()` === default (JSON.parse throws,
  falls to the catch).
- `setItem(STORAGE_KEY,'["IDE00193","IDE00201","IDE00202","IDE00193"]')` → length 3
  (slice to MAX).

---

## 2. `public/js/gauge.js` (NEW — Dev)

Pure SVG component. **Calculation separated from wiring** (AC3): the angle/color
functions are pure and unit-testable without a real DOM. No `window.addEventListener`.

```js
export const GAUGE_RADIUS = 82;
export const GAUGE_CIRC = 2 * Math.PI * GAUGE_RADIUS; // ≈ 515.2212

/** Arc stroke per state (ok uses accent, not success — parity with the design). */
export const GAUGE_STROKE = Object.freeze({
  ok: 'var(--accent)', warn: 'var(--warn)', danger: 'var(--danger)',
});
/** Status text color per state. */
export const GAUGE_STATUS_COLOR = Object.freeze({
  ok: 'var(--success)', warn: 'var(--warn)', danger: 'var(--danger)',
});

/**
 * Clamps v to [0,1].
 * @param {number} v @returns {number}
 */
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * stroke-dashoffset proportional to the value: GAUGE_CIRC * (1 - clamp01(value/max)).
 * value/max=0 → offset=GAUGE_CIRC (empty arc); =1 → offset=0 (full arc). (AC3)
 * @param {number} value @param {number} max @param {number} [circ=GAUGE_CIRC]
 * @returns {number} never NaN if max>0; if max<=0 returns circ (empty arc).
 */
export function gaugeDashoffset(value, max, circ = GAUGE_CIRC) {
  if (!(max > 0)) return circ;
  return circ * (1 - clamp01(value / max));
}

/**
 * First threshold whose `limit` is >= value (value <= limit), or the final catch-all
 * (without `limit`). The array MUST be in ascending order of `limit`. (AC3)
 * @param {ReadonlyArray<import('./sensor_display_catalog.js').GaugeThreshold>} thresholds
 * @param {number} value
 * @returns {import('./sensor_display_catalog.js').GaugeThreshold}
 */
export function gaugeState(thresholds, value) {
  for (const t of thresholds) {
    if (t.limit === undefined || value <= t.limit) return t;
  }
  return thresholds[thresholds.length - 1];
}

/**
 * Formats the gauge number: decimals=0 → rounding + es-ES locale; otherwise → toFixed.
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta @param {number} value
 * @returns {string}
 */
export function formatGaugeValue(meta, value) {
  return meta.decimals === 0
    ? Math.round(value).toLocaleString('es-ES')
    : value.toFixed(meta.decimals);
}

/**
 * Renders the SVG gauge. value=null → no-data state (empty arc, value "—",
 * status "—" without color). With a numeric value: applies dashoffset+stroke+status per
 * gaugeState. The static SVG (track/fill circles) goes through innerHTML of a template;
 * the DATA (value, status) always through textContent. Sets inline BOTH strokeDasharray
 * (=GAUGE_CIRC) and strokeDashoffset so as not to depend on the CSS value. (AC3)
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement} <div class="gauge-wrap small"> … </div>
 */
export function renderGauge(meta, value) { /* see DOM structure in §4.2 */ }
```

**AC3 oracles (Tests, pure, no DOM):**
- `gaugeDashoffset(15, 30)` ≈ `GAUGE_CIRC * 0.5` (≈ 257.61); `gaugeDashoffset(0,30)===GAUGE_CIRC`;
  `gaugeDashoffset(30,30)===0`; `gaugeDashoffset(45,30)===0` (clamp).
- `gaugeState(DISPLAY_META.IDE00193.thresholds, 15).state==='ok'` (15<=18);
  `…, 20).state==='warn'` (18<20<=25); `…, 27).state==='danger'` (catch-all);
  `…, 18).state==='ok'` (inclusive edge).
- `GAUGE_STROKE[gaugeState(th, 27).state] === 'var(--danger)'`.
- (jsdom, optional) `renderGauge(getDisplayMeta('IDE00193'), 15)`: `.gauge-fill` with
  `style.strokeDashoffset` == `String(gaugeDashoffset(15,30))` and `style.stroke==='var(--accent)'`;
  `.gauge-value.textContent==='15,0'`; `.gauge-status.textContent==='Normal'`.

---

## 3. `public/js/boolean_indicator.js` (NEW — Dev) + extraction in `dashboard.js`

```js
/**
 * On/Off indicator. Byte-identical output to the previous .sensor-bitfield block of
 * dashboard.js (contract asserted by web_dashboard_viewmodel.test.ts). Data through
 * textContent. (§0.1, AC7)
 * @param {boolean} on
 * @returns {HTMLElement} <div class="sensor-bitfield sensor-bitfield--{on|off}"
 *   data-on="{true|false}">{ON|OFF}</div>
 */
export function renderBooleanIndicator(on) {
  const state = on ? 'on' : 'off';
  const bf = document.createElement('div');
  bf.className = `sensor-bitfield sensor-bitfield--${state}`;
  bf.textContent = on ? 'ON' : 'OFF';
  bf.dataset.on = String(on);
  return bf;
}
```

**`dashboard.js` (MODIFIED — Dev):** import `renderBooleanIndicator` and replace the
BITFIELD branch of `renderSensorCard` (lines 126-131) with:
```js
if (vm.kind === 'BITFIELD') { root.appendChild(renderBooleanIndicator(vm.on)); return root; }
```
The DOM output does NOT change. Tests do NOT touch `web_dashboard_viewmodel.test.ts` (its assertions
keep passing = verification of AC7).

---

## 4. `public/js/views/widgets_grid.js` (NEW — Dev)

Pure render of the grid, cards, empty slots, modal and the **chart mount seam**
(AC4). No `window.addEventListener`. Uses the `el()` helper (copy the same one from home.js).

```js
import { MAX_WIDGETS } from '../sensor_display_catalog.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createChart } from '../chart.js';
```

### 4.1 Labels and text helpers

```js
/** Readable label of the vizKind (for the modal). */
export const VIZ_LABEL = Object.freeze({
  line: 'Gráfica en tiempo real', gauge: 'Indicador circular', boolean: 'Indicador On/Off',
});
```

### 4.2 Exact DOM structure of each card (`renderWidgetCard`)

```js
/**
 * Card of a pinned widget according to meta.vizKind. value=null = no-data (real initial
 * state: the backend answers 503 without hardware). Data through textContent.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} [value=null]
 * @returns {HTMLElement}
 */
export function renderWidgetCard(meta, value) { … }
```
- Common container: `<article class="panel widget-card" data-widget="{did}">`.
- **line** (`IDE00201`):
  ```
  <article class="panel widget-card" data-widget="IDE00201">
    <div class="panel-head">
      <h3>{meta.name}</h3>
      <span class="widget-value mono"><b>{value|—}</b><small>{meta.unit}</small></span>
    </div>
    <div class="widget-chart" data-did="IDE00201"></div>   ← uPlot mount (NOT a hand-drawn <canvas>)
  </article>
  ```
- **gauge** (`IDE00193`): `panel-head`(h3) + `renderGauge(meta, value)` as the body.
- **boolean** (`IDE00202`): `panel-head`(h3) + `renderBooleanIndicator(value != null && value !== 0)`.

  The internal `renderGauge` (§2) produces:
  ```
  <div class="gauge-wrap small">
    <svg viewBox="0 0 200 200" class="gauge" aria-hidden="true">
      <circle cx="100" cy="100" r="82" class="gauge-track"/>
      <circle cx="100" cy="100" r="82" class="gauge-fill"/>  ← style.strokeDasharray/Offset/stroke inline
    </svg>
    <div class="gauge-center">
      <span class="gauge-value mono">{formatGaugeValue|—}</span>
      <span class="gauge-unit">{meta.unit.toUpperCase()}</span>
      <span class="gauge-status">{state.text|—}</span>       ← style.color inline per state
    </div>
  </div>
  ```

### 4.3 Empty slot + grid

```js
/**
 * Tappable empty slot "+ Añadir telemetría". The click wiring is done by home.js
 * (delegation); here only the markup + data-hook.
 * @returns {HTMLButtonElement} <button class="widget-card widget-empty" data-add-slot>
 */
export function renderEmptySlot() { … } // "+" svg + <span>Añadir telemetría</span>

/**
 * Full grid: <div class="widgets-grid" id="widgetsGrid"> with one card per pinned
 * DID (in order) + empty slots up to MAX_WIDGETS. DEFENSIVE: trims pinned to
 * MAX_WIDGETS → NEVER renders >3 cards nor negative slot counts. DIDs without meta are
 * omitted. Initial value null (no data). (AC2)
 * @param {string[]} pinned
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 *        - inject getDisplayMeta (allows testing without coupling the catalog).
 * @returns {HTMLElement}
 */
export function buildWidgetsGrid(pinned, resolve) { … }
```
Body: `const capped = pinned.slice(0, MAX_WIDGETS);` iterate `capped` → `renderWidgetCard`;
then `for (let i = capped.filter(hasMeta).length; i < MAX_WIDGETS; i++) grid.append(renderEmptySlot())`.

**AC2 oracles (Tests):** `buildWidgetsGrid(['IDE00193','IDE00201','IDE00202','IDE00193'], getDisplayMeta)`
→ `querySelectorAll('.widget-card').length===3` and `.widget-empty` length 0. With `[]` →
0 `.widget-card[data-widget]` and 3 `.widget-empty`.

### 4.4 Chart mount seam (AC4)

```js
/**
 * Mounts a real line chart (uPlot via chart.js) over the mount of a line widget.
 * createChart is injectable for testing without uPlot/canvas. (AC4)
 * @param {HTMLElement} mountEl - the card's .widget-chart.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {{ createChart?: typeof createChart }} [deps]
 * @returns {import('../chart.js').Chart}
 */
export function mountLineWidget(mountEl, meta, deps = {}) {
  const make = deps.createChart || createChart;
  return make(mountEl, { label: meta.name });
}
```
**AC4 oracle (Tests):** `const spy = jest.fn(() => ({push,reset,destroy,size:()=>0}));`
`mountLineWidget(div, getDisplayMeta('IDE00201'), { createChart: spy });`
`expect(spy).toHaveBeenCalledWith(div, expect.objectContaining({ label: 'Corriente N280 Compresor' }));`
Proves that the line uses `createChart` (not hand drawing).

### 4.5 Modal body (3 modes) — pure render

```js
/**
 * @typedef {'add'|'remove'|'modify'} TlmMode
 * @typedef {Object} TlmModel
 * @property {string} title
 * @property {string} sub
 * @property {HTMLElement} list  - <ul class="tlm-option-list"> (possibly empty)
 */

/**
 * Builds title+sub+list of the modal for a mode. Pure: receives pinned and the resolver;
 * does not touch localStorage nor the global DOM. The ROWS carry data-hooks so that
 * home.js delegates clicks (data-add-key / data-remove-key / data-apply-idx + <select>).
 * @param {TlmMode} mode
 * @param {string[]} pinned
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @param {ReadonlyArray<string>} allDids  - Object.keys(DISPLAY_META) (catalog universe)
 * @returns {TlmModel}
 */
export function renderTlmModalBody(mode, pinned, resolve, allDids) { … }
```

**EXACT texts (oracles AC6/Tests) — `title` per mode:**
| mode | title |
|---|---|
| add | `Añadir telemetría` |
| remove | `Quitar telemetría` |
| modify | `Modificar telemetría` |

**`sub` per mode/state (EXACT evaluation order):**
- **add**:
  1. `pinned.length >= MAX_WIDGETS` → `Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.`  ← **AC6 / real default state** (3 pinned, MAX 3).
  2. else `available.length === 0` → `Ya tienes ancladas todas las telemetrías disponibles.`
  3. else → `Elige qué telemetría anclar a la pantalla principal ({pinned.length}/3).`
- **remove**:
  1. `pinned.length === 0` → `No hay telemetrías ancladas todavía.`
  2. else → `Elige qué telemetría quitar de la pantalla principal.`
- **modify**:
  1. `pinned.length === 0` → `No hay telemetrías ancladas para modificar.`
  2. else → `Cambia cualquiera de tus telemetrías ancladas por otra del catálogo.`

`available = allDids.filter(d => pinned.indexOf(d) === -1)`.

**List rows (`<li class="tlm-option-row">`):**
- add (only if there are available ones): `<span><b>{name}</b><br><span class="tlm-option-meta">{category} · {VIZ_LABEL[vizKind]}{unit? ' · '+unit : ''}</span></span>` + `<button data-add-key="{did}">Añadir</button>`.
- remove: same meta + `<button class="danger" data-remove-key="{did}">Quitar</button>`.
- modify (one row per pinned DID, idx = position): `<span><b>{name}</b><br><span class="tlm-option-meta">Actualmente en la ranura {idx+1}</span></span>` + `<select class="tlm-select" data-idx="{idx}">` with `<option>` for `[did].concat(available)` (the current one `selected`, label=name) + `<button data-apply-idx="{idx}">Aplicar</button>`.

**AC6 oracle (Tests):** `renderTlmModalBody('add', ['IDE00193','IDE00201','IDE00202'], getDisplayMeta, Object.keys(DISPLAY_META)).sub === 'Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.'` and its `list` has no `[data-add-key]` rows. With `pinned=['IDE00193']`: `sub` starts with `Elige qué telemetría anclar` and `list` has 2 `[data-add-key]` rows.

---

## 5. `public/js/views/home.js` (MODIFIED — Dev · IO / manual-verify)

**Keep unchanged** all current exports (covered by green tests: `renderHero`,
`renderHealthCard(s)`, `renderQuickActions`, `renderAlertsPanel`, `pickActiveDeviceId`,
`connectActiveDevice`, `wireVehicleName`, etc.) and the `dispatchEvent('home:rendered')`.

**New imports:**
```js
import { loadPinned, savePinned, getDisplayMeta, DISPLAY_META, MAX_WIDGETS }
  from '../sensor_display_catalog.js';
import { buildWidgetsGrid, mountLineWidget, renderTlmModalBody } from './widgets_grid.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createPoller } from '../polling.js';
```

### 5.1 Composition in `#home-body` (extends `composeHomeBody`, §3 of 0018)
New order via `replaceChildren(...)`:
1. `heroInner` (`renderHero(VEHICLE_INFO)` + `renderHealthCards()`) — same.
2. `renderQuickActions(null)` — same.
3. **`telemetrySection`** (NEW): `<section class="panel-free">` containing
   `<div class="section-head"><h2>Telemetría anclada</h2><div class="telemetry-toolbar">…</div></div>`
   + `buildWidgetsGrid(loadPinned(), getDisplayMeta)`. Toolbar = 3 `<button class="tlm-btn">`
   with `id="btn-add-telemetry"` "Añadir", `id="btn-remove-telemetry"` "Quitar",
   `id="btn-edit-telemetry"` "Modificar".
4. `legacyGrid` (`.home-legacy-grid` with vehicle3d/connection/nav/sensorMenu/vehicleCard) — same.
5. `renderAlertsPanel()` — same.

In addition, `home.js` injects **once** the modal into `document.body` (if it does not exist):
`<div class="modal-backdrop" id="tlm-backdrop" hidden><div class="modal modal-wide">`
`<div class="modal-head"><h3 id="tlm-title"></h3><button class="modal-close" id="tlm-close" aria-label="Cerrar">✕</button></div>`
`<p class="modal-sub" id="tlm-sub"></p><ul class="tlm-option-list" id="tlm-body"></ul></div></div>`.

### 5.2 Modal wiring (IO)
- Mutable state in the closure of `initHomeView`: `let pinned = loadPinned();`.
- `openTlmModal(mode)`: `const m = renderTlmModalBody(mode, pinned, getDisplayMeta, Object.keys(DISPLAY_META));`
  set `#tlm-title`.textContent=m.title, `#tlm-sub`.textContent=m.sub,
  `#tlm-body`.replaceChildren(...m.list.childNodes); `#tlm-backdrop`.hidden=false; store `currentMode`.
- Toolbar: `btn-add`→open('add'), `btn-remove`→open('remove'), `btn-edit`→open('modify').
- Empty grid slot: delegation over the grid → `[data-add-slot]` → open('add').
- Delegation on `#tlm-body` (click):
  - `[data-add-key]` and add mode and `pinned.length<MAX_WIDGETS`: `pinned.push(key)`; `savePinned(pinned)`;
    `rebuildGrid()`; re-render of the modal body (same mode).
  - `[data-remove-key]` and remove mode: `splice`; `savePinned`; `rebuildGrid()`; re-render modal.
  - `[data-apply-idx]` (modify mode): read the row's `<select data-idx>`; if `newKey!==pinned[idx]`:
    `pinned[idx]=newKey`; `savePinned(pinned)`; `rebuildGrid()`; re-render modal. (AC5 round-trip)
- Close: `#tlm-close` and click on the backdrop (target===backdrop) → `hidden=true`.

### 5.3 `rebuildGrid()` + poller (IO / manual-verify · avoids leaks — LESSONS §12)
- `rebuildGrid()`: `destroyCharts()` (destroy every live `Chart` in the Map before rebuilding);
  replace `#widgetsGrid` with `buildWidgetsGrid(pinned, getDisplayMeta)`; for each pinned DID
  with `vizKind==='line'` → `charts.set(did, mountLineWidget(mountEl, meta))`.
- `const runtime = new Map();` (did → { chart? }). A **single** `createPoller` for the whole
  Home; on each tick, for each DID in `pinned`: `api.readSensor(did)` →
  - line → `chart.push(Date.now(), value)` + update `.widget-value b`.textContent.
  - gauge → replace the card's `.gauge-wrap` with `renderGauge(meta, value)`
    (or patch dashoffset/stroke/status in place).
  - boolean → replace `.sensor-bitfield` with `renderBooleanIndicator(value!==0)`.
  - error/503 → leave the widget in its no-data state (do not break the loop; `readSensor` 503
    throws `ApiError`, catch per DID as `dashboard.js:onTick` does).
- Start the poller after the first build; `poller.start()`. (Lifecycle identical
  to `dashboard.js`; it is not stopped when changing section — same current behavior.)

**Review note (LESSONS §12):** point Review at the correctness of `rebuildGrid`/poller —
that `destroyCharts()` is ALWAYS called before rebuilding the grid (do not accumulate uPlot
instances when pinning/unpinning/modifying), and that there is a single timer. The green suite does NOT cover this
IO path.

---

## 6. `public/css/app.css` (MODIFIED — Dev)

Port **verbatim** from the design's `css/app.css` (what 0018 explicitly left
unported) the blocks, exact values already verified in the design:
- `.section-head` (l242-246), `.live-tag` (l247-251) [optional], `.telemetry-toolbar`+`.tlm-btn`+`.tlm-btn-link` (l260-276).
- `.widgets-grid` (l279-281), `.widget-card`/`.widget-value`(+`b`/`small`) (l282-285),
  `.widget-empty`(+hover) (l288-296). **Replace `.widget-canvas` with `.widget-chart`**
  (`width:100%; flex:1; display:block; min-height:0;`) because the mount is a `<div>` for
  uPlot, not a `<canvas>`.
- Gauge: `.gauge-wrap`(+`.small`) (l298-299), `.gauge` (l300), `.gauge-track` (l301),
  `.gauge-fill` (l302-306 — keeps `stroke-dasharray:515.2` as a fallback; JS sets inline),
  `.gauge-center` (l307-310), `.gauge-value`/`.gauge-unit`/`.gauge-status` (l311-313).
- Modals: `.modal-backdrop`(+`[hidden]`) (l339-344), `.modal`(+`.modal-wide`) (l345-350),
  `.modal-head`(+`h3`) (l351-352), `.modal-close` (l353), `.modal-sub` (l354),
  `.tlm-option-list` (l375), `.tlm-option-row`(+meta/button/button.danger) (l376-388),
  `.tlm-select` (l389-393).
- Responsive: in `@media (max-width:1080px)` add `.widgets-grid{grid-template-columns:repeat(2,1fr)}`;
  in `@media (max-width:760px)` add `.widgets-grid{grid-template-columns:1fr}`,
  `.section-head{flex-direction:column;align-items:flex-start;gap:10px}`,
  `.telemetry-toolbar{flex-wrap:wrap}` (l415, l427-429).

Do NOT port `.toast`/`.scan-spinner`/`@keyframes spin` (there are no toasts in 0019; the feedback
for pin/remove is the grid's own re-render — reconciliation: no toast system).
`.sensor-bitfield`/`.sensor-bitfield--on/--off` already exist (0014) → reused by the
boolean widget, unchanged.

---

## 7. Files to create/modify (owner)

| File | Action | Owner |
|---|---|---|
| `packages/backend/public/js/sensor_display_catalog.js` | NEW — meta + loadPinned/savePinned | Dev |
| `packages/backend/public/js/gauge.js` | NEW — pure compute + renderGauge | Dev |
| `packages/backend/public/js/boolean_indicator.js` | NEW — renderBooleanIndicator (shared) | Dev |
| `packages/backend/public/js/views/widgets_grid.js` | NEW — grid/cards/slot/modal/seam | Dev |
| `packages/backend/public/js/views/home.js` | MODIFIED — composes grid+toolbar+modal, poller (IO) | Dev |
| `packages/backend/public/js/views/dashboard.js` | MODIFIED — BITFIELD branch → renderBooleanIndicator (pure extraction, identical output) | Dev |
| `packages/backend/public/css/app.css` | MODIFIED — port widget/gauge/modal/tlm/section-head + responsive | Dev |
| `packages/backend/tests/unit/web_sensor_display_catalog.test.ts` | NEW — DISPLAY_META, getDisplayMeta, loadPinned/savePinned (AC1, AC5-persist) | Tests |
| `packages/backend/tests/unit/web_gauge.test.ts` | NEW — gaugeDashoffset, gaugeState, GAUGE_STROKE, formatGaugeValue, renderGauge (AC3) | Tests |
| `packages/backend/tests/unit/web_widgets_grid.test.ts` | NEW — buildWidgetsGrid (AC2), mountLineWidget (AC4), renderTlmModalBody texts (AC6), renderWidgetCard per vizKind | Tests |
| `packages/backend/tests/unit/web_dashboard_viewmodel.test.ts` | DO NOT MODIFY — stays green = proof of AC7 after the extraction | Tests (verify) |

New tests are NOT listed for `home.js`/`initHomeView` (IO/manual-verify). The AC5
localStorage round-trip is covered at the `savePinned`+`loadPinned` level in
`web_sensor_display_catalog.test.ts` (write pinned → re-load === what was written, trimmed/filtered).

**Test infra (do not touch):** jest project `web` (jsdom) with `tsconfig.jest-web.json`
(`allowJs`+`isolatedModules`); imports from `../../public/js/...`. Run by direct path:
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent`.
The new modules are pure (no `window.addEventListener`) → safe to import in jsdom.

---

## 8. Risks + mitigation (trivial cost)

1. **`BooleanIndicator` non-existent in the web (§0.1)** — risk of duplicating or breaking AC7.
   Mitigation: pure extraction to `boolean_indicator.js` with byte-identical output; use it in
   `dashboard.js` and the widget. `web_dashboard_viewmodel.test.ts` unchanged = proof of AC7.
2. **Real catalog of only 3 sensors, all pinned by default** — when opening "Añadir" with
   3/3, `available=0` and `pinned.length>=MAX`; the evaluation order (§4.5) makes the
   limit message win. Also, with `pinned.length===3` the grid does NOT paint empty slots, so
   the grid's "+ Añadir telemetría" button does not appear; the only access to "Añadir" is the
   toolbar, which shows the limit notice. Correct and documented behavior (AC6). The
   component is generic: when the catalog grows (SPEC 0020), available ones and
   slots appear without touching code.
3. **Non-normative gauge thresholds** — they are presentation defaults, not backend domain
   rules. Marked as such in DISPLAY_META. Tests use these values as the oracle of
   `gaugeState`; internal consistency (not the physical value) is what is verified → no
   risk of a miscalculated oracle (LESSONS §14). `gaugeDashoffset` is computed by formula,
   not by hand.
4. **`GAUGE_CIRC` vs CSS `stroke-dasharray`** — `renderGauge` sets `strokeDasharray` and
   `strokeDashoffset` **inline** with `GAUGE_CIRC` → independent of the CSS `515.2`; no
   arc mismatch.
5. **uPlot instance leak when re-pinning** (LESSONS §12) — `rebuildGrid()` calls
   `destroyCharts()` ALWAYS before rebuilding; a single poller. Review verifies it (§5.3).
6. **uPlot global available to home.js** — `index.html` loads `uplot.iife.min.js` (l198)
   before `home.js` (l200); `mountLineWidget`→`createChart` uses `globalThis.uPlot`. In
   jsdom there is no uPlot, but AC4 injects a `createChart` spy → no uPlot dependency in tests.
7. **`sensor_catalog.js` unit of `IDE00202` is `'boolean'`** — the boolean widget ignores the
   unit (does not show it); the modal's meta line omits it when appropriate. No fake data.
8. **No toast system (reconciliation)** — the design confirmed pin/remove with toasts;
   here the feedback is the immediate re-render of the grid + the modal body. `.toast` and its JS
   are not ported. Documented; it does not break any AC.

**No circular import:** `home.js` → `widgets_grid.js`/`gauge.js`/`boolean_indicator.js`/
`sensor_display_catalog.js` (single direction); `dashboard.js` → `boolean_indicator.js`
(single direction); no new module imports `home.js`/`dashboard.js`.
