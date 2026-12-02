/**
 * Advanced telemetry view: full sensor list with category filter, pin/unpin to
 * Home, and an expanded-chart modal. Pure render (filter/chips/row/pin/list) +
 * a modal seam + the IO wiring `mountTelemetryAdvanced` (mount/dispose, SPEC 0016
 * pattern). NO window auto-init listener — app.js lazy-imports and mounts it.
 * Zero new engine: reuses 0019 viz (renderGauge/renderBooleanIndicator/createChart).
 */

import * as api from '../api_client.js';
import { SENSOR_CATALOG } from '../sensor_catalog.js';
import {
  getDisplayMeta, MAX_WIDGETS, loadPinned, savePinned, PINNED_CHANGED_EVENT,
} from '../sensor_display_catalog.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createChart } from '../chart.js';
import { createPoller } from '../polling.js';
import { VIZ_LABEL } from './widgets_grid.js';

/**
 * @typedef {import('../sensor_display_catalog.js').ResolvedMeta} ResolvedMeta
 */

/** Chip/state of the "no category" filter (shows everything). */
export const ALL_CATEGORY = 'Todos';

/** EXACT pin-button labels per state (RF3). */
export const PIN_LABELS = Object.freeze({
  pinned: 'Anclado ✓',
  available: 'Anclar a inicio',
  limit: 'Límite alcanzado',
});

/** "Expand" icon (static decorative SVG). */
const EXPAND_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
  '<path d="M9 3H3V9M15 3H21V9M21 15V21H15M3 15V21H9" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Static DOM of the expanded-chart modal (mount is a <div> for uPlot, not <canvas>). */
const CHART_MODAL_HTML =
  '<div class="modal modal-wide modal-chart" role="dialog" aria-modal="true" aria-labelledby="adv-chart-title">' +
    '<div class="modal-head">' +
      '<h3 id="adv-chart-title" class="modal-chart-title"></h3>' +
      '<button class="modal-close" id="adv-chart-close" aria-label="Cerrar">✕</button>' +
    '</div>' +
    '<p class="modal-sub modal-chart-sub"></p>' +
    '<div class="chart-expanded">' +
      '<div class="chart-canvas-wrap"><div class="chart-expanded-mount"></div></div>' +
    '</div>' +
  '</div>';

/**
 * Create an element with an optional class and text.
 * @param {string} tag
 * @param {string} [cls]
 * @param {string} [text]
 * @returns {HTMLElement}
 */
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

/**
 * Parse a static (decorative, data-free) SVG/HTML string into a node.
 * @param {string} markup
 * @returns {Node}
 */
function staticMarkup(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup;
  return tpl.content;
}

/**
 * Categories present in the catalog, in appearance order, preceded by ALL_CATEGORY.
 * OCP: derived from the real catalog, no fixed list. DIDs without meta are ignored.
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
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
 * Show/hide the container rows by category. A row matches if
 * category===ALL_CATEGORY or row.dataset.category===category. Sets row.hidden.
 * Pure w.r.t. globals (DOM-in). (CA2)
 * @param {HTMLElement} listEl - container with .sensor-row[data-category] rows.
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

/**
 * Filter-chip container. The chip whose `data-category===active` gets `.active`.
 * Click wiring lives in mountTelemetryAdvanced (delegation).
 * @param {string[]} categories - output of listCategories.
 * @param {string} active
 * @returns {HTMLElement} <div class="adv-filters"> of <button class="filter-chip" data-category>…
 */
export function renderFilterChips(categories, active) {
  const wrap = el('div', 'adv-filters');
  for (const cat of categories) {
    const chip = /** @type {HTMLButtonElement} */ (
      el('button', cat === active ? 'filter-chip active' : 'filter-chip', cat));
    chip.type = 'button';
    chip.dataset.category = cat;
    wrap.appendChild(chip);
  }
  return wrap;
}

/**
 * Pin-button state of a DID given the pinned set.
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
 * Pin/unpin button. `pinned` → `.pinned` class (enabled, allows unpin); `limit`
 * → DISABLED; `available` → enabled. `data-pin-key` hook for delegation.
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
 * Recompute IN-PLACE the state of every `[data-pin-key]` button under `container`
 * (class + textContent + disabled) without recreating rows or touching charts.
 * Called after each pin/unpin (pinning can flip others to 'limit'). Pure (DOM-in).
 * @param {HTMLElement} container
 * @param {string[]} pinned
 * @returns {void}
 */
export function syncPinButtons(container, pinned) {
  for (const btn of container.querySelectorAll('[data-pin-key]')) {
    const st = pinButtonState(/** @type {HTMLElement} */ (btn).dataset.pinKey, pinned);
    btn.className = st === 'pinned' ? 'sensor-pin-btn pinned' : 'sensor-pin-btn';
    btn.textContent = PIN_LABELS[st];
    /** @type {HTMLButtonElement} */ (btn).disabled = st === 'limit';
  }
}

/**
 * The .sensor-info cell: category tag + name.
 * @param {ResolvedMeta} meta
 * @returns {HTMLElement}
 */
function sensorInfo(meta) {
  const info = el('div', 'sensor-info');
  info.appendChild(el('span', 'sensor-category-tag', meta.category));
  info.appendChild(el('h3', undefined, meta.name));
  return info;
}

/**
 * The .sensor-viz cell per vizKind: line → .widget-chart mount + Expand button;
 * gauge → renderGauge; boolean → renderBooleanIndicator. (CA5: line mounts uPlot.)
 * @param {ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement}
 */
function sensorViz(meta, value) {
  const viz = el('div', 'sensor-viz');
  if (meta.vizKind === 'line') {
    const mount = el('div', 'widget-chart');
    mount.dataset.did = meta.did;
    const expand = /** @type {HTMLButtonElement} */ (el('button', 'sensor-expand-btn'));
    expand.type = 'button';
    expand.dataset.expandKey = meta.did;
    expand.setAttribute('aria-label', 'Ampliar');
    expand.appendChild(staticMarkup(EXPAND_SVG));
    viz.append(mount, expand);
  } else if (meta.vizKind === 'gauge') {
    viz.appendChild(renderGauge(meta, value));
  } else {
    viz.appendChild(renderBooleanIndicator(value != null && value !== 0));
  }
  return viz;
}

/**
 * The .sensor-value cell: numeric value + unit for line/gauge; "—" for boolean.
 * @param {ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement}
 */
function sensorValue(meta, value) {
  const cell = el('div', 'sensor-value');
  const num = el('span', 'sensor-value-num mono');
  const isBoolean = meta.vizKind === 'boolean';
  num.appendChild(el('b', undefined, isBoolean || value == null ? '—' : String(value)));
  if (!isBoolean) num.appendChild(el('small', undefined, meta.unit));
  cell.appendChild(num);
  return cell;
}

/**
 * A sensor row. Reuses WITHOUT duplicating the 0019 viz. value=null = no-data
 * state (real: backend 503 with no hardware). Data via textContent. (CA1)
 * @param {ResolvedMeta} meta
 * @param {number|null} value
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-row" data-did data-category>
 */
export function renderSensorRow(meta, value, pinned) {
  const row = el('div', 'sensor-row');
  row.dataset.did = meta.did;
  row.dataset.category = meta.category;
  row.append(
    sensorInfo(meta),
    sensorViz(meta, value),
    sensorValue(meta, value),
    renderPinButton(meta.did, pinButtonState(meta.did, pinned)),
  );
  return row;
}

/**
 * Full list: one row per catalog DID, in order. DIDs without meta are omitted. (CA1)
 * @param {ReadonlyArray<string>} dids
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
 * @param {string[]} pinned
 * @returns {HTMLElement} <div class="sensor-list" id="adv-sensor-list">
 */
export function buildSensorList(dids, resolve, pinned) {
  const list = el('div', 'sensor-list');
  list.id = 'adv-sensor-list';
  for (const did of dids) {
    const meta = resolve(did);
    if (!meta) continue;
    list.appendChild(renderSensorRow(meta, null, pinned));
  }
  return list;
}

/**
 * @typedef {Object} ExpandModal
 * @property {(meta:ResolvedMeta)=>void} open
 * @property {()=>void} close
 * @property {(ts:number,value:number)=>void} push - feed the chart if open.
 * @property {()=>(string|null)} currentDid
 * @property {()=>boolean} isOpen
 */

/**
 * Expanded-chart modal controller. Mounts ONE createChart at a larger size
 * (width 600 / height 300) on open and DESTROYS it on close. `open` defensively
 * closes any prior instance → at most 1 chart alive; no leak on repeated opens
 * (same verification pattern as SPEC 0016 CA3). createChart injectable.
 * @param {HTMLElement} backdrop - the #adv-chart-backdrop (§4).
 * @param {{ createChart?: typeof createChart }} [deps]
 * @returns {ExpandModal}
 */
export function createExpandModal(backdrop, deps = {}) {
  const make = deps.createChart || createChart;
  const mount = /** @type {HTMLElement} */ (backdrop.querySelector('.chart-expanded-mount'));
  /** @type {import('../chart.js').Chart|null} */
  let chart = null;
  /** @type {string|null} */
  let did = null;
  const close = () => {
    if (chart) { chart.destroy(); chart = null; }
    did = null;
    backdrop.hidden = true;
  };
  const open = (meta) => {
    close();
    backdrop.querySelector('.modal-chart-title').textContent = meta.name;
    backdrop.querySelector('.modal-chart-sub').textContent = `${meta.category} · ${VIZ_LABEL.line}`;
    chart = make(mount, { label: meta.name, width: 600, height: 300 });
    did = meta.did;
    backdrop.hidden = false;
  };
  const push = (ts, value) => { if (chart) chart.push(ts, value); };
  return { open, close, push, currentDid: () => did, isOpen: () => backdrop.hidden === false };
}

/**
 * @typedef {Object} TelemetryAdvancedHandle
 * @property {() => void} dispose - stops the poller, destroys charts (rows + modal),
 *   removes listeners, detaches the modal from body and clears the section.
 *   Idempotent. (CA6)
 */

/**
 * Get-or-create the #adv-chart-backdrop modal in document.body (once).
 * @returns {HTMLElement}
 */
function ensureExpandModal() {
  const existing = document.getElementById('adv-chart-backdrop');
  if (existing) return existing;
  const backdrop = el('div', 'modal-backdrop');
  backdrop.id = 'adv-chart-backdrop';
  backdrop.hidden = true;
  backdrop.appendChild(staticMarkup(CHART_MODAL_HTML));
  document.body.appendChild(backdrop);
  return backdrop;
}

/**
 * Mount a real line chart (uPlot via chart.js) onto a row's mount div.
 * @param {HTMLElement} mountEl
 * @param {ResolvedMeta} meta
 * @param {typeof createChart} make
 * @returns {import('../chart.js').Chart}
 */
function mountLine(mountEl, meta, make) {
  return make(mountEl, { label: meta.name });
}

/**
 * Mount the advanced telemetry view on `root` (#telemetry-advanced): filter chips
 * + row list + line charts + single poller + "Expand" modal. IO/side-effecting.
 * Returns a handle with dispose() (SPEC 0016 pattern). Deps injectable for headless
 * tests.
 * @param {HTMLElement} root
 * @param {{ createChart?: typeof createChart, readSensor?: typeof api.readSensor,
 *          intervalMs?: number }} [deps]
 * @returns {TelemetryAdvancedHandle}
 */
export function mountTelemetryAdvanced(root, deps = {}) {
  const make = deps.createChart || createChart;
  const read = deps.readSensor || api.readSensor;
  const dids = SENSOR_CATALOG.map((s) => s.did);
  let pinned = loadPinned();
  let activeCat = ALL_CATEGORY;
  let disposed = false;

  const filtersEl = /** @type {HTMLElement} */ (root.querySelector('#adv-filters'));
  const listEl = /** @type {HTMLElement} */ (root.querySelector('#adv-sensor-list'));
  const categories = listCategories(dids, getDisplayMeta);

  filtersEl.replaceChildren(...renderFilterChips(categories, activeCat).childNodes);
  listEl.replaceChildren(...buildSensorList(dids, getDisplayMeta, pinned).childNodes);

  /** @type {Map<string, import('../chart.js').Chart>} */
  const charts = new Map();
  for (const did of dids) {
    const meta = getDisplayMeta(did);
    if (!meta || meta.vizKind !== 'line') continue;
    const mount = /** @type {HTMLElement|null} */ (listEl.querySelector(`.widget-chart[data-did="${did}"]`));
    if (mount) charts.set(did, mountLine(mount, meta, make));
  }

  const backdrop = ensureExpandModal();
  const expand = createExpandModal(backdrop, { createChart: make });

  /** @param {ResolvedMeta} meta @param {number} value */
  const applyReading = (meta, value) => {
    const row = listEl.querySelector(`.sensor-row[data-did="${meta.did}"]`);
    if (!row) return;
    if (meta.vizKind === 'line') {
      charts.get(meta.did)?.push(Date.now(), value);
      const b = row.querySelector('.sensor-value-num b');
      if (b) b.textContent = String(value);
      if (expand.currentDid() === meta.did) expand.push(Date.now(), value);
    } else if (meta.vizKind === 'gauge') {
      row.querySelector('.gauge-wrap')?.replaceWith(renderGauge(meta, value));
    } else {
      row.querySelector('.sensor-bitfield')?.replaceWith(renderBooleanIndicator(value !== 0));
    }
  };

  const onTick = async () => {
    for (const did of dids) {
      const meta = getDisplayMeta(did);
      if (!meta) continue;
      try { applyReading(meta, (await read(did)).value); } catch { /* keep no-data */ }
    }
  };
  const poller = createPoller({ intervalMs: deps.intervalMs ?? 2000, onTick });

  /** @param {Event} event */
  const onFilterClick = (event) => {
    const chip = /** @type {HTMLElement} */ (event.target).closest('[data-category]');
    if (!chip) return;
    activeCat = /** @type {HTMLElement} */ (chip).dataset.category;
    for (const c of filtersEl.querySelectorAll('.filter-chip')) {
      c.classList.toggle('active', /** @type {HTMLElement} */ (c).dataset.category === activeCat);
    }
    applyFilter(listEl, activeCat);
  };

  /** @param {string} did Toggle-pin a DID, persist, sync buttons, notify Home. */
  const togglePin = (did) => {
    const i = pinned.indexOf(did);
    if (i !== -1) pinned.splice(i, 1);
    else if (pinned.length < MAX_WIDGETS) pinned.push(did);
    else return;
    savePinned(pinned);
    syncPinButtons(listEl, pinned);
    document.dispatchEvent(new CustomEvent(PINNED_CHANGED_EVENT));
  };

  /** @param {Event} event */
  const onListClick = (event) => {
    const t = /** @type {HTMLElement} */ (event.target);
    const pin = t.closest('[data-pin-key]');
    if (pin) return togglePin(/** @type {HTMLElement} */ (pin).dataset.pinKey);
    const exp = t.closest('[data-expand-key]');
    if (exp) expand.open(getDisplayMeta(/** @type {HTMLElement} */ (exp).dataset.expandKey));
  };

  const onCloseClick = () => expand.close();
  /** @param {Event} event */
  const onBackdropClick = (event) => { if (event.target === backdrop) expand.close(); };
  const closeBtn = backdrop.querySelector('#adv-chart-close');

  filtersEl.addEventListener('click', onFilterClick);
  listEl.addEventListener('click', onListClick);
  closeBtn?.addEventListener('click', onCloseClick);
  backdrop.addEventListener('click', onBackdropClick);
  poller.start();

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    poller.stop();
    for (const c of charts.values()) c.destroy();
    charts.clear();
    expand.close();
    filtersEl.removeEventListener('click', onFilterClick);
    listEl.removeEventListener('click', onListClick);
    closeBtn?.removeEventListener('click', onCloseClick);
    backdrop.removeEventListener('click', onBackdropClick);
    backdrop.remove();
    filtersEl.replaceChildren();
    listEl.replaceChildren();
  };
  return { dispose };
}
