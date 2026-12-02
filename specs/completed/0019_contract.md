# SPEC 0019 — Contrato de Arquitectura (Widgets de telemetría anclables · grid Home)

Tier M. Front puro (`packages/backend/public`). Reutiliza `chart.js`/`uplot` (0014), el
patrón de polling (`polling.js`), el catálogo real de 3 sensores (`sensor_catalog.js`) y
el shell de Home (0018). Tests trabajan en `tests/`, Dev en `public/`, en paralelo, contra
los contratos exactos de este documento.

---

## 0. Reconciliación de alcance — DEBE leerse primero (2 hallazgos)

### 0.1 `BooleanIndicator` NO existe en el web (colisión RF1/RF3 ↔ realidad)
La SPEC dice "boolean → ya tiene `BooleanIndicator`, SPEC 0008 CA5 — reutilizar, no
duplicar". **`BooleanIndicator` es un componente React Native de `packages/mobile`
(`src/components/BooleanIndicator.tsx`); no es importable desde `public/js`.** El
equivalente web ya existente es el bloque `.sensor-bitfield` inline dentro de
`dashboard.js:renderSensorCard` (líneas 126-131), cuya salida exacta está aserida por
`web_dashboard_viewmodel.test.ts:158-173` (`.sensor-bitfield.sensor-bitfield--on`,
`data-on="true"`, `textContent==='ON'`).

**Resolución (honra "no duplicar"):** extraer ese bloque a un módulo puro nuevo
`public/js/boolean_indicator.js` con `renderBooleanIndicator(on)` que produce **salida
byte-idéntica**, y hacer que **tanto** `dashboard.js` **como** el widget lo consuman. La
extracción es una refactorización pura de coste trivial → los tests de dashboard siguen
verdes (CA7). Es la mitigación de coste trivial que CLAUDE.md §4.2 manda aplicar de entrada.

### 0.2 `vizKind: 'gauge'` es un override de PRESENTACIÓN sobre el `kind` de dominio
En `sensor_catalog.js` los `kind` reales son: `IDE00193`=LINEAR, `IDE00201`=LINEAR,
`IDE00202`=BITFIELD. El `vizKind` del catálogo de display (RF1) es una capa de
presentación **encima** del `kind`: `IDE00193` (LINEAR de dominio) se **presenta** como
gauge. No cambia el dominio ni el DTO del backend; solo cómo se pinta.

### 0.3 Desviaciones del plan de archivos de la SPEC (SRP)
- La SPEC preveía "grid + modal en `home.js`". Se separa en un módulo `widgets_grid.js`
  (render puro + seams testeables) para SRP y para no inflar `home.js` (ya 527 líneas).
  `home.js` solo orquesta (IO). Esto NO cambia qué agentes corren, solo el reparto de
  archivos.
- Se añade `boolean_indicator.js` (nuevo) y `dashboard.js` (modificado, extracción pura),
  no previstos en la SPEC. Justificación: §0.1.
- `index.html` NO se toca: los módulos nuevos son importados por `home.js`/`dashboard.js`
  (no son entry-scripts), y el modal lo inyecta `home.js` en el DOM. El CSS de
  widget/gauge/modal/toast (que 0018 dejó explícitamente sin portar) se porta ahora →
  `app.css` MODIFICADO.

---

## 1. `public/js/sensor_display_catalog.js` (NUEVO — Dev)

Módulo puro, **sin** `window.addEventListener` (es una lib, no un entry-script). Metadatos
de presentación + persistencia de anclaje. `unit`/`name`/`kind` NO se duplican: se leen de
`sensor_catalog.js` (fuente única) vía `getSensor`.

```js
import { getSensor } from './sensor_catalog.js';

/**
 * @typedef {Object} DisplayMeta
 * @property {string} category
 * @property {'line'|'gauge'|'boolean'} vizKind
 * @property {number} decimals
 * @property {number|null} max               - techo del gauge (null para line/boolean).
 * @property {ReadonlyArray<GaugeThreshold>|null} thresholds - solo gauge; null si no.
 */
/**
 * @typedef {Object} GaugeThreshold
 * @property {number} [limit]                 - ausente en el último (catch-all).
 * @property {'ok'|'warn'|'danger'} state
 * @property {string} text
 */
/**
 * DisplayMeta + campos de dominio ya fusionados (lo que consumen render/grid).
 * @typedef {DisplayMeta & { did:string, name:string, unit:string,
 *   kind:'LINEAR'|'BITFIELD' }} ResolvedMeta
 */

/**
 * Metadatos de presentación por DID real. Los 3 DIDs de sensor_catalog.js.
 * Los umbrales del gauge son DEFAULTS DE PRESENTACIÓN (no límites normativos de dominio).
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
/** Default = los 3 DIDs reales, en orden de catálogo. */
export const DEFAULT_PINNED = Object.freeze(['IDE00193', 'IDE00201', 'IDE00202']);

/**
 * DisplayMeta fusionado con los campos de dominio (name/unit/kind) de sensor_catalog.
 * @param {string} did
 * @returns {ResolvedMeta|undefined} undefined si el DID no existe en ninguno de los dos.
 */
export function getDisplayMeta(did) {
  const meta = DISPLAY_META[did];
  const entry = getSensor(did);
  if (!meta || !entry) return undefined;
  return { did, name: entry.name, unit: entry.unit, kind: entry.kind, ...meta };
}

/**
 * DIDs anclados persistidos. localStorage vacío/ilegible → DEFAULT_PINNED. Filtra DIDs
 * que ya no existen en DISPLAY_META; si tras filtrar queda vacío → DEFAULT_PINNED. Recorta
 * a MAX_WIDGETS. Nunca lanza. (CA1)
 * @returns {string[]}
 */
export function loadPinned() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(saved) && saved.length) {
      const valid = saved.filter((k) => typeof k === 'string' && DISPLAY_META[k]);
      if (valid.length) return valid.slice(0, MAX_WIDGETS);
    }
  } catch (_) { /* localStorage deshabilitado/corrupto → default */ }
  return DEFAULT_PINNED.slice();
}

/**
 * Persiste el array de DIDs anclados como JSON. Nunca lanza (try/catch). (CA5)
 * @param {string[]} pinned
 * @returns {void}
 */
export function savePinned(pinned) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned)); } catch (_) { /* no-op */ }
}
```

**Oráculos CA1 (Tests):**
- `localStorage` vacío → `loadPinned()` === `['IDE00193','IDE00201','IDE00202']`.
- `setItem(STORAGE_KEY, '["IDE00193","IDE99999"]')` → `loadPinned()` === `['IDE00193']`
  (filtra el inexistente, no lanza).
- `setItem(STORAGE_KEY, '["IDE99999"]')` → `loadPinned()` === default (todos filtrados).
- `setItem(STORAGE_KEY, 'no-json{')` → `loadPinned()` === default (JSON.parse lanza,
  cae al catch).
- `setItem(STORAGE_KEY,'["IDE00193","IDE00201","IDE00202","IDE00193"]')` → longitud 3
  (slice a MAX).

---

## 2. `public/js/gauge.js` (NUEVO — Dev)

Componente SVG puro. **Cálculo separado del wiring** (CA3): las funciones de ángulo/color
son puras y unit-testeables sin DOM real. Sin `window.addEventListener`.

```js
export const GAUGE_RADIUS = 82;
export const GAUGE_CIRC = 2 * Math.PI * GAUGE_RADIUS; // ≈ 515.2212

/** Stroke del arco por estado (ok usa acento, no success — paridad con el diseño). */
export const GAUGE_STROKE = Object.freeze({
  ok: 'var(--accent)', warn: 'var(--warn)', danger: 'var(--danger)',
});
/** Color del texto de estado por estado. */
export const GAUGE_STATUS_COLOR = Object.freeze({
  ok: 'var(--success)', warn: 'var(--warn)', danger: 'var(--danger)',
});

/**
 * Clampa v a [0,1].
 * @param {number} v @returns {number}
 */
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * stroke-dashoffset proporcional al valor: GAUGE_CIRC * (1 - clamp01(value/max)).
 * value/max=0 → offset=GAUGE_CIRC (arco vacío); =1 → offset=0 (arco lleno). (CA3)
 * @param {number} value @param {number} max @param {number} [circ=GAUGE_CIRC]
 * @returns {number} nunca NaN si max>0; si max<=0 devuelve circ (arco vacío).
 */
export function gaugeDashoffset(value, max, circ = GAUGE_CIRC) {
  if (!(max > 0)) return circ;
  return circ * (1 - clamp01(value / max));
}

/**
 * Primer threshold cuyo `limit` es >= value (value <= limit), o el catch-all final
 * (sin `limit`). El array DEBE estar en orden ascendente de `limit`. (CA3)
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
 * Formatea el número del gauge: decimals=0 → redondeo + locale es-ES; si no → toFixed.
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta @param {number} value
 * @returns {string}
 */
export function formatGaugeValue(meta, value) {
  return meta.decimals === 0
    ? Math.round(value).toLocaleString('es-ES')
    : value.toFixed(meta.decimals);
}

/**
 * Renderiza el gauge SVG. value=null → estado sin-datos (arco vacío, valor "—",
 * status "—" sin color). Con value numérico: aplica dashoffset+stroke+status según
 * gaugeState. El SVG estático (círculos track/fill) va por innerHTML de un template;
 * los DATOS (valor, status) siempre por textContent. Setea inline BOTH strokeDasharray
 * (=GAUGE_CIRC) y strokeDashoffset para no depender del valor de CSS. (CA3)
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement} <div class="gauge-wrap small"> … </div>
 */
export function renderGauge(meta, value) { /* ver estructura DOM en §4.2 */ }
```

**Oráculos CA3 (Tests, puros, sin DOM):**
- `gaugeDashoffset(15, 30)` ≈ `GAUGE_CIRC * 0.5` (≈ 257.61); `gaugeDashoffset(0,30)===GAUGE_CIRC`;
  `gaugeDashoffset(30,30)===0`; `gaugeDashoffset(45,30)===0` (clamp).
- `gaugeState(DISPLAY_META.IDE00193.thresholds, 15).state==='ok'` (15<=18);
  `…, 20).state==='warn'` (18<20<=25); `…, 27).state==='danger'` (catch-all);
  `…, 18).state==='ok'` (borde inclusivo).
- `GAUGE_STROKE[gaugeState(th, 27).state] === 'var(--danger)'`.
- (jsdom, opcional) `renderGauge(getDisplayMeta('IDE00193'), 15)`: `.gauge-fill` con
  `style.strokeDashoffset` == `String(gaugeDashoffset(15,30))` y `style.stroke==='var(--accent)'`;
  `.gauge-value.textContent==='15,0'`; `.gauge-status.textContent==='Normal'`.

---

## 3. `public/js/boolean_indicator.js` (NUEVO — Dev) + extracción en `dashboard.js`

```js
/**
 * Indicador On/Off. Salida byte-idéntica al bloque .sensor-bitfield previo de
 * dashboard.js (contrato aserido por web_dashboard_viewmodel.test.ts). Datos por
 * textContent. (§0.1, CA7)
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

**`dashboard.js` (MODIFICADO — Dev):** importar `renderBooleanIndicator` y reemplazar el
branch BITFIELD de `renderSensorCard` (líneas 126-131) por:
```js
if (vm.kind === 'BITFIELD') { root.appendChild(renderBooleanIndicator(vm.on)); return root; }
```
La salida DOM NO cambia. Tests NO tocan `web_dashboard_viewmodel.test.ts` (sus aserciones
siguen pasando = verificación de CA7).

---

## 4. `public/js/views/widgets_grid.js` (NUEVO — Dev)

Render puro del grid, tarjetas, slots vacíos, modal y el **seam de montaje de chart**
(CA4). Sin `window.addEventListener`. Usa el helper `el()` (copiar el mismo de home.js).

```js
import { MAX_WIDGETS } from '../sensor_display_catalog.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createChart } from '../chart.js';
```

### 4.1 Etiquetas y helpers de texto

```js
/** Etiqueta legible del vizKind (para el modal). */
export const VIZ_LABEL = Object.freeze({
  line: 'Gráfica en tiempo real', gauge: 'Indicador circular', boolean: 'Indicador On/Off',
});
```

### 4.2 Estructura DOM exacta de cada tarjeta (`renderWidgetCard`)

```js
/**
 * Tarjeta de un widget anclado según meta.vizKind. value=null = sin-datos (estado
 * inicial real: el backend responde 503 sin hardware). Datos por textContent.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} [value=null]
 * @returns {HTMLElement}
 */
export function renderWidgetCard(meta, value) { … }
```
- Contenedor común: `<article class="panel widget-card" data-widget="{did}">`.
- **line** (`IDE00201`):
  ```
  <article class="panel widget-card" data-widget="IDE00201">
    <div class="panel-head">
      <h3>{meta.name}</h3>
      <span class="widget-value mono"><b>{valor|—}</b><small>{meta.unit}</small></span>
    </div>
    <div class="widget-chart" data-did="IDE00201"></div>   ← mount de uPlot (NO <canvas> a mano)
  </article>
  ```
- **gauge** (`IDE00193`): `panel-head`(h3) + `renderGauge(meta, value)` como cuerpo.
- **boolean** (`IDE00202`): `panel-head`(h3) + `renderBooleanIndicator(value != null && value !== 0)`.

  `renderGauge` interno (§2) produce:
  ```
  <div class="gauge-wrap small">
    <svg viewBox="0 0 200 200" class="gauge" aria-hidden="true">
      <circle cx="100" cy="100" r="82" class="gauge-track"/>
      <circle cx="100" cy="100" r="82" class="gauge-fill"/>  ← style.strokeDasharray/Offset/stroke inline
    </svg>
    <div class="gauge-center">
      <span class="gauge-value mono">{formatGaugeValue|—}</span>
      <span class="gauge-unit">{meta.unit.toUpperCase()}</span>
      <span class="gauge-status">{state.text|—}</span>       ← style.color inline por estado
    </div>
  </div>
  ```

### 4.3 Slot vacío + grid

```js
/**
 * Slot vacío pulsable "+ Añadir telemetría". El wiring del click lo hace home.js
 * (delegación); aquí solo el marcado + data-hook.
 * @returns {HTMLButtonElement} <button class="widget-card widget-empty" data-add-slot>
 */
export function renderEmptySlot() { … } // svg "+" + <span>Añadir telemetría</span>

/**
 * Grid completo: <div class="widgets-grid" id="widgetsGrid"> con una tarjeta por DID
 * anclado (en orden) + slots vacíos hasta MAX_WIDGETS. DEFENSIVO: recorta pinned a
 * MAX_WIDGETS → NUNCA renderiza >3 tarjetas ni negativos de slots. DIDs sin meta se
 * omiten. value inicial null (sin-datos). (CA2)
 * @param {string[]} pinned
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 *        - inyectar getDisplayMeta (permite test sin acoplar el catálogo).
 * @returns {HTMLElement}
 */
export function buildWidgetsGrid(pinned, resolve) { … }
```
Cuerpo: `const capped = pinned.slice(0, MAX_WIDGETS);` iterar `capped` → `renderWidgetCard`;
luego `for (let i = capped.filter(hasMeta).length; i < MAX_WIDGETS; i++) grid.append(renderEmptySlot())`.

**Oráculos CA2 (Tests):** `buildWidgetsGrid(['IDE00193','IDE00201','IDE00202','IDE00193'], getDisplayMeta)`
→ `querySelectorAll('.widget-card').length===3` y `.widget-empty` length 0. Con `[]` →
0 `.widget-card[data-widget]` y 3 `.widget-empty`.

### 4.4 Seam de montaje de chart (CA4)

```js
/**
 * Monta una gráfica de línea real (uPlot vía chart.js) sobre el mount de un widget line.
 * createChart es inyectable para test sin uPlot/canvas. (CA4)
 * @param {HTMLElement} mountEl - el .widget-chart de la tarjeta.
 * @param {import('../sensor_display_catalog.js').ResolvedMeta} meta
 * @param {{ createChart?: typeof createChart }} [deps]
 * @returns {import('../chart.js').Chart}
 */
export function mountLineWidget(mountEl, meta, deps = {}) {
  const make = deps.createChart || createChart;
  return make(mountEl, { label: meta.name });
}
```
**Oráculo CA4 (Tests):** `const spy = jest.fn(() => ({push,reset,destroy,size:()=>0}));`
`mountLineWidget(div, getDisplayMeta('IDE00201'), { createChart: spy });`
`expect(spy).toHaveBeenCalledWith(div, expect.objectContaining({ label: 'Corriente N280 Compresor' }));`
Prueba que la línea usa `createChart` (no dibujo a mano).

### 4.5 Cuerpo del modal (3 modos) — render puro

```js
/**
 * @typedef {'add'|'remove'|'modify'} TlmMode
 * @typedef {Object} TlmModel
 * @property {string} title
 * @property {string} sub
 * @property {HTMLElement} list  - <ul class="tlm-option-list"> (posiblemente vacío)
 */

/**
 * Construye title+sub+list del modal para un modo. Puro: recibe pinned y el resolver;
 * no toca localStorage ni el DOM global. Las FILAS llevan data-hooks para que home.js
 * delegue clicks (data-add-key / data-remove-key / data-apply-idx + <select>).
 * @param {TlmMode} mode
 * @param {string[]} pinned
 * @param {(did:string)=>(import('../sensor_display_catalog.js').ResolvedMeta|undefined)} resolve
 * @param {ReadonlyArray<string>} allDids  - Object.keys(DISPLAY_META) (universo del catálogo)
 * @returns {TlmModel}
 */
export function renderTlmModalBody(mode, pinned, resolve, allDids) { … }
```

**Textos EXACTOS (oráculos CA6/Tests) — `title` por modo:**
| modo | title |
|---|---|
| add | `Añadir telemetría` |
| remove | `Quitar telemetría` |
| modify | `Modificar telemetría` |

**`sub` por modo/estado (orden de evaluación EXACTO):**
- **add**:
  1. `pinned.length >= MAX_WIDGETS` → `Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.`  ← **CA6 / estado real por defecto** (3 anclados, MAX 3).
  2. else `disponibles.length === 0` → `Ya tienes ancladas todas las telemetrías disponibles.`
  3. else → `Elige qué telemetría anclar a la pantalla principal ({pinned.length}/3).`
- **remove**:
  1. `pinned.length === 0` → `No hay telemetrías ancladas todavía.`
  2. else → `Elige qué telemetría quitar de la pantalla principal.`
- **modify**:
  1. `pinned.length === 0` → `No hay telemetrías ancladas para modificar.`
  2. else → `Cambia cualquiera de tus telemetrías ancladas por otra del catálogo.`

`disponibles = allDids.filter(d => pinned.indexOf(d) === -1)`.

**Filas de la lista (`<li class="tlm-option-row">`):**
- add (solo si hay disponibles): `<span><b>{name}</b><br><span class="tlm-option-meta">{category} · {VIZ_LABEL[vizKind]}{unit? ' · '+unit : ''}</span></span>` + `<button data-add-key="{did}">Añadir</button>`.
- remove: idem meta + `<button class="danger" data-remove-key="{did}">Quitar</button>`.
- modify (una fila por DID anclado, idx = posición): `<span><b>{name}</b><br><span class="tlm-option-meta">Actualmente en la ranura {idx+1}</span></span>` + `<select class="tlm-select" data-idx="{idx}">` con `<option>` para `[did].concat(disponibles)` (el actual `selected`, label=name) + `<button data-apply-idx="{idx}">Aplicar</button>`.

**Oráculo CA6 (Tests):** `renderTlmModalBody('add', ['IDE00193','IDE00201','IDE00202'], getDisplayMeta, Object.keys(DISPLAY_META)).sub === 'Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.'` y su `list` no tiene filas `[data-add-key]`. Con `pinned=['IDE00193']`: `sub` empieza por `Elige qué telemetría anclar` y `list` tiene 2 filas `[data-add-key]`.

---

## 5. `public/js/views/home.js` (MODIFICADO — Dev · IO / manual-verify)

**Conservar sin cambios** todos los exports actuales (los cubren tests verdes: `renderHero`,
`renderHealthCard(s)`, `renderQuickActions`, `renderAlertsPanel`, `pickActiveDeviceId`,
`connectActiveDevice`, `wireVehicleName`, etc.) y el `dispatchEvent('home:rendered')`.

**Nuevos imports:**
```js
import { loadPinned, savePinned, getDisplayMeta, DISPLAY_META, MAX_WIDGETS }
  from '../sensor_display_catalog.js';
import { buildWidgetsGrid, mountLineWidget, renderTlmModalBody } from './widgets_grid.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createPoller } from '../polling.js';
```

### 5.1 Composición en `#home-body` (extiende `composeHomeBody`, §3 de 0018)
Nuevo orden vía `replaceChildren(...)`:
1. `heroInner` (`renderHero(VEHICLE_INFO)` + `renderHealthCards()`) — igual.
2. `renderQuickActions(null)` — igual.
3. **`telemetrySection`** (NUEVO): `<section class="panel-free">` conteniendo
   `<div class="section-head"><h2>Telemetría anclada</h2><div class="telemetry-toolbar">…</div></div>`
   + `buildWidgetsGrid(loadPinned(), getDisplayMeta)`. Toolbar = 3 `<button class="tlm-btn">`
   con `id="btn-add-telemetry"` "Añadir", `id="btn-remove-telemetry"` "Quitar",
   `id="btn-edit-telemetry"` "Modificar".
4. `legacyGrid` (`.home-legacy-grid` con vehicle3d/connection/nav/sensorMenu/vehicleCard) — igual.
5. `renderAlertsPanel()` — igual.

Además, `home.js` inyecta **una vez** el modal en `document.body` (si no existe):
`<div class="modal-backdrop" id="tlm-backdrop" hidden><div class="modal modal-wide">`
`<div class="modal-head"><h3 id="tlm-title"></h3><button class="modal-close" id="tlm-close" aria-label="Cerrar">✕</button></div>`
`<p class="modal-sub" id="tlm-sub"></p><ul class="tlm-option-list" id="tlm-body"></ul></div></div>`.

### 5.2 Wiring del modal (IO)
- Estado mutable en la clausura de `initHomeView`: `let pinned = loadPinned();`.
- `openTlmModal(mode)`: `const m = renderTlmModalBody(mode, pinned, getDisplayMeta, Object.keys(DISPLAY_META));`
  setear `#tlm-title`.textContent=m.title, `#tlm-sub`.textContent=m.sub,
  `#tlm-body`.replaceChildren(...m.list.childNodes); `#tlm-backdrop`.hidden=false; guardar `currentMode`.
- Toolbar: `btn-add`→open('add'), `btn-remove`→open('remove'), `btn-edit`→open('modify').
- Slot vacío del grid: delegación sobre el grid → `[data-add-slot]` → open('add').
- Delegación en `#tlm-body` (click):
  - `[data-add-key]` y modo add y `pinned.length<MAX_WIDGETS`: `pinned.push(key)`; `savePinned(pinned)`;
    `rebuildGrid()`; re-render del cuerpo del modal (mismo modo).
  - `[data-remove-key]` y modo remove: `splice`; `savePinned`; `rebuildGrid()`; re-render modal.
  - `[data-apply-idx]` (modo modify): leer `<select data-idx>` de la fila; si `newKey!==pinned[idx]`:
    `pinned[idx]=newKey`; `savePinned(pinned)`; `rebuildGrid()`; re-render modal. (CA5 round-trip)
- Cerrar: `#tlm-close` y click en el backdrop (target===backdrop) → `hidden=true`.

### 5.3 `rebuildGrid()` + poller (IO / manual-verify · evita fugas — LESSONS §12)
- `rebuildGrid()`: `destroyCharts()` (destruir todo `Chart` vivo del Map antes de reconstruir);
  reemplazar el `#widgetsGrid` por `buildWidgetsGrid(pinned, getDisplayMeta)`; para cada DID
  anclado con `vizKind==='line'` → `charts.set(did, mountLineWidget(mountEl, meta))`.
- `const runtime = new Map();` (did → { chart? }). Un **único** `createPoller` para toda la
  Home; en cada tick, por cada DID en `pinned`: `api.readSensor(did)` →
  - line → `chart.push(Date.now(), value)` + actualizar `.widget-value b`.textContent.
  - gauge → reemplazar el `.gauge-wrap` de la tarjeta por `renderGauge(meta, value)`
    (o parchear dashoffset/stroke/status in-place).
  - boolean → reemplazar `.sensor-bitfield` por `renderBooleanIndicator(value!==0)`.
  - error/503 → dejar el widget en su estado sin-datos (no romper el loop; `readSensor` 503
    lanza `ApiError`, capturar por DID como hace `dashboard.js:onTick`).
- Iniciar el poller tras la primera construcción; `poller.start()`. (Ciclo de vida idéntico
  al de `dashboard.js`; no se detiene al cambiar de sección — mismo comportamiento actual.)

**Nota de Review (LESSONS §12):** apuntar Review a la correctitud de `rebuildGrid`/poller —
que `destroyCharts()` se llama SIEMPRE antes de reconstruir el grid (no acumular instancias
uPlot al anclar/desanclar/modificar), y que hay un solo timer. La suite verde NO cubre este
camino IO.

---

## 6. `public/css/app.css` (MODIFICADO — Dev)

Portar **verbatim** del `css/app.css` del diseño (lo que 0018 dejó explícitamente sin
portar) los bloques, valores exactos ya verificados en el diseño:
- `.section-head` (l242-246), `.live-tag` (l247-251) [opcional], `.telemetry-toolbar`+`.tlm-btn`+`.tlm-btn-link` (l260-276).
- `.widgets-grid` (l279-281), `.widget-card`/`.widget-value`(+`b`/`small`) (l282-285),
  `.widget-empty`(+hover) (l288-296). **Sustituir `.widget-canvas` por `.widget-chart`**
  (`width:100%; flex:1; display:block; min-height:0;`) porque el mount es un `<div>` para
  uPlot, no un `<canvas>`.
- Gauge: `.gauge-wrap`(+`.small`) (l298-299), `.gauge` (l300), `.gauge-track` (l301),
  `.gauge-fill` (l302-306 — mantiene `stroke-dasharray:515.2` como fallback; JS setea inline),
  `.gauge-center` (l307-310), `.gauge-value`/`.gauge-unit`/`.gauge-status` (l311-313).
- Modales: `.modal-backdrop`(+`[hidden]`) (l339-344), `.modal`(+`.modal-wide`) (l345-350),
  `.modal-head`(+`h3`) (l351-352), `.modal-close` (l353), `.modal-sub` (l354),
  `.tlm-option-list` (l375), `.tlm-option-row`(+meta/button/button.danger) (l376-388),
  `.tlm-select` (l389-393).
- Responsive: en `@media (max-width:1080px)` añadir `.widgets-grid{grid-template-columns:repeat(2,1fr)}`;
  en `@media (max-width:760px)` añadir `.widgets-grid{grid-template-columns:1fr}`,
  `.section-head{flex-direction:column;align-items:flex-start;gap:10px}`,
  `.telemetry-toolbar{flex-wrap:wrap}` (l415, l427-429).

NO portar `.toast`/`.scan-spinner`/`@keyframes spin` (no hay toasts en 0019; el feedback
de anclar/quitar es el propio re-render del grid — reconciliación: sin sistema de toast).
`.sensor-bitfield`/`.sensor-bitfield--on/--off` ya existen (0014) → reutilizadas por el
widget boolean, sin cambios.

---

## 7. Archivos a crear/modificar (responsable)

| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/public/js/sensor_display_catalog.js` | NUEVO — meta + loadPinned/savePinned | Dev |
| `packages/backend/public/js/gauge.js` | NUEVO — compute puro + renderGauge | Dev |
| `packages/backend/public/js/boolean_indicator.js` | NUEVO — renderBooleanIndicator (compartido) | Dev |
| `packages/backend/public/js/views/widgets_grid.js` | NUEVO — grid/tarjetas/slot/modal/seam | Dev |
| `packages/backend/public/js/views/home.js` | MODIFICADO — compone grid+toolbar+modal, poller (IO) | Dev |
| `packages/backend/public/js/views/dashboard.js` | MODIFICADO — branch BITFIELD → renderBooleanIndicator (extracción pura, salida idéntica) | Dev |
| `packages/backend/public/css/app.css` | MODIFICADO — portar widget/gauge/modal/tlm/section-head + responsive | Dev |
| `packages/backend/tests/unit/web_sensor_display_catalog.test.ts` | NUEVO — DISPLAY_META, getDisplayMeta, loadPinned/savePinned (CA1, CA5-persist) | Tests |
| `packages/backend/tests/unit/web_gauge.test.ts` | NUEVO — gaugeDashoffset, gaugeState, GAUGE_STROKE, formatGaugeValue, renderGauge (CA3) | Tests |
| `packages/backend/tests/unit/web_widgets_grid.test.ts` | NUEVO — buildWidgetsGrid (CA2), mountLineWidget (CA4), renderTlmModalBody textos (CA6), renderWidgetCard por vizKind | Tests |
| `packages/backend/tests/unit/web_dashboard_viewmodel.test.ts` | NO MODIFICAR — sigue verde = prueba CA7 tras la extracción | Tests (verificar) |

**NO** se listan tests nuevos para `home.js`/`initHomeView` (IO/manual-verify). El
round-trip localStorage de CA5 se cubre a nivel de `savePinned`+`loadPinned` en
`web_sensor_display_catalog.test.ts` (write pinned → re-load === lo escrito, recortado/filtrado).

**Infra de test (no tocar):** proyecto jest `web` (jsdom) con `tsconfig.jest-web.json`
(`allowJs`+`isolatedModules`); imports desde `../../public/js/...`. Ejecutar por ruta directa:
`cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent`.
Los módulos nuevos son puros (sin `window.addEventListener`) → seguros de importar en jsdom.

---

## 8. Riesgos + mitigación (coste trivial)

1. **`BooleanIndicator` inexistente en web (§0.1)** — riesgo de duplicar o de romper CA7.
   Mitigación: extracción pura a `boolean_indicator.js` con salida byte-idéntica; usarla en
   `dashboard.js` y el widget. `web_dashboard_viewmodel.test.ts` sin cambios = prueba de CA7.
2. **Catálogo real de solo 3 sensores, todos anclados por defecto** — al abrir "Añadir" con
   3/3, `disponibles=0` y `pinned.length>=MAX`; el orden de evaluación (§4.5) hace ganar el
   mensaje de límite. Además, con `pinned.length===3` el grid NO pinta slots vacíos, así que
   el botón "+ Añadir telemetría" del grid no aparece; el único acceso a "Añadir" es la
   toolbar, que muestra el aviso de límite. Comportamiento correcto y documentado (CA6). El
   componente es genérico: cuando el catálogo crezca (SPEC 0020), aparecen disponibles y
   slots sin tocar código.
3. **Umbrales del gauge no normativos** — son defaults de presentación, no reglas de dominio
   del backend. Marcados como tales en DISPLAY_META. Tests usan estos valores como oráculo de
   `gaugeState`; la consistencia interna (no el valor físico) es lo que se verifica → sin
   riesgo de oráculo mal calculado (LESSONS §14). `gaugeDashoffset` se calcula por fórmula,
   no a mano.
4. **`GAUGE_CIRC` vs `stroke-dasharray` de CSS** — `renderGauge` setea `strokeDasharray` y
   `strokeDashoffset` **inline** con `GAUGE_CIRC` → independiente del `515.2` del CSS; sin
   desajuste de arco.
5. **Fuga de instancias uPlot al re-anclar** (LESSONS §12) — `rebuildGrid()` llama
   `destroyCharts()` SIEMPRE antes de reconstruir; un solo poller. Review lo verifica (§5.3).
6. **uPlot global disponible para home.js** — `index.html` carga `uplot.iife.min.js` (l198)
   antes de `home.js` (l200); `mountLineWidget`→`createChart` usa `globalThis.uPlot`. En
   jsdom no hay uPlot, pero CA4 inyecta un `createChart` spy → sin dependencia de uPlot en tests.
7. **`sensor_catalog.js` unit de `IDE00202` es `'boolean'`** — el widget boolean ignora la
   unidad (no la muestra); la meta line del modal la omite cuando procede. Sin dato falso.
8. **Sin sistema de toast (reconciliación)** — el diseño confirmaba anclar/quitar con toasts;
   aquí el feedback es el re-render inmediato del grid + del cuerpo del modal. No se porta
   `.toast` ni su JS. Documentado; no rompe ninguna CA.

**Sin import circular:** `home.js` → `widgets_grid.js`/`gauge.js`/`boolean_indicator.js`/
`sensor_display_catalog.js` (dirección única); `dashboard.js` → `boolean_indicator.js`
(dirección única); ningún módulo nuevo importa `home.js`/`dashboard.js`.
