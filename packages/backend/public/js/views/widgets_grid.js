/**
 * Pure render of the telemetry grid, cards, empty slots, modal body, plus the
 * injectable chart-mount seam (CA4). No window listeners; IO (poller, click
 * wiring, localStorage) lives in home.js. Uses a local `el()` (same as home.js).
 */

import { MAX_WIDGETS } from '../sensor_display_catalog.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createChart } from '../chart.js';

/**
 * @typedef {import('../sensor_display_catalog.js').ResolvedMeta} ResolvedMeta
 */

/** Human-readable label per vizKind (for the modal). */
export const VIZ_LABEL = Object.freeze({
  line: 'Gráfica en tiempo real', gauge: 'Indicador circular', boolean: 'Indicador On/Off',
});

/** Modal titles per mode. */
const TLM_TITLE = Object.freeze({
  add: 'Añadir telemetría', remove: 'Quitar telemetría', modify: 'Modificar telemetría',
});

/** "+" icon for the empty slot. */
const PLUS_SVG =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none">' +
  '<path d="M12 5V19M5 12H19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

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
 * panel-head with just the widget title (gauge/boolean cards).
 * @param {string} name
 * @returns {HTMLElement}
 */
function widgetHead(name) {
  const head = el('div', 'panel-head');
  head.appendChild(el('h3', undefined, name));
  return head;
}

/**
 * Line-widget body: panel-head (name + value chip) + uPlot mount div.
 * @param {ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement[]} [head, mount]
 */
function lineBody(meta, value) {
  const head = widgetHead(meta.name);
  const chip = el('span', 'widget-value mono');
  chip.appendChild(el('b', undefined, value == null ? '—' : String(value)));
  chip.appendChild(el('small', undefined, meta.unit));
  head.appendChild(chip);
  const mount = el('div', 'widget-chart');
  mount.dataset.did = meta.did;
  return [head, mount];
}

/**
 * Widget card for a pinned DID, rendered per meta.vizKind. value=null = no-data
 * (real initial state: backend returns 503 with no hardware). Data via textContent.
 * @param {ResolvedMeta} meta
 * @param {number|null} [value=null]
 * @returns {HTMLElement}
 */
export function renderWidgetCard(meta, value = null) {
  const card = el('article', 'panel widget-card');
  card.dataset.widget = meta.did;
  if (meta.vizKind === 'line') card.append(...lineBody(meta, value));
  else if (meta.vizKind === 'gauge') card.append(widgetHead(meta.name), renderGauge(meta, value));
  else card.append(widgetHead(meta.name), renderBooleanIndicator(value != null && value !== 0));
  return card;
}

/**
 * Empty, pressable "+ Añadir telemetría" slot. The click wiring lives in home.js
 * (delegation via [data-add-slot]); here only the markup + data-hook.
 * @returns {HTMLButtonElement}
 */
export function renderEmptySlot() {
  const btn = /** @type {HTMLButtonElement} */ (el('button', 'widget-card widget-empty'));
  btn.type = 'button';
  btn.dataset.addSlot = '';
  const tpl = document.createElement('template');
  tpl.innerHTML = PLUS_SVG;
  btn.appendChild(tpl.content);
  btn.appendChild(el('span', undefined, 'Añadir telemetría'));
  return btn;
}

/**
 * Full grid: one card per pinned DID (in order) + empty slots up to MAX_WIDGETS.
 * DEFENSIVE: caps pinned to MAX_WIDGETS → never >3 cards nor negative slots. DIDs
 * without meta are skipped. Initial value null (no-data). (CA2)
 * @param {string[]} pinned
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve - inject getDisplayMeta.
 * @returns {HTMLElement}
 */
export function buildWidgetsGrid(pinned, resolve) {
  const grid = el('div', 'widgets-grid');
  grid.id = 'widgetsGrid';
  const capped = pinned.slice(0, MAX_WIDGETS);
  let rendered = 0;
  for (const did of capped) {
    const meta = resolve(did);
    if (!meta) continue;
    grid.appendChild(renderWidgetCard(meta, null));
    rendered += 1;
  }
  for (let i = rendered; i < MAX_WIDGETS; i += 1) grid.appendChild(renderEmptySlot());
  return grid;
}

/**
 * Mount a real line chart (uPlot via chart.js) onto a line widget's mount div.
 * createChart is injectable so tests run without uPlot/canvas. (CA4)
 * @param {HTMLElement} mountEl - the .widget-chart of the card.
 * @param {ResolvedMeta} meta
 * @param {{ createChart?: typeof createChart }} [deps]
 * @returns {import('../chart.js').Chart}
 */
export function mountLineWidget(mountEl, meta, deps = {}) {
  const make = deps.createChart || createChart;
  return make(mountEl, { label: meta.name });
}

/**
 * @typedef {'add'|'remove'|'modify'} TlmMode
 * @typedef {Object} TlmModel
 * @property {string} title
 * @property {string} sub
 * @property {HTMLElement} list  - <ul class="tlm-option-list"> (possibly empty)
 */

/**
 * "{category} · {VIZ_LABEL}[ · unit]" descriptor for a resolved meta.
 * @param {ResolvedMeta} meta
 * @returns {string}
 */
function metaLine(meta) {
  const base = `${meta.category} · ${VIZ_LABEL[meta.vizKind]}`;
  return meta.unit ? `${base} · ${meta.unit}` : base;
}

/**
 * Sub text per mode/state, in the EXACT evaluation order of the contract (§4.5).
 * @param {TlmMode} mode
 * @param {string[]} pinned
 * @param {string[]} disponibles
 * @returns {string}
 */
function tlmSub(mode, pinned, disponibles) {
  if (mode === 'add') {
    if (pinned.length >= MAX_WIDGETS) return 'Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.';
    if (disponibles.length === 0) return 'Ya tienes ancladas todas las telemetrías disponibles.';
    return `Elige qué telemetría anclar a la pantalla principal (${pinned.length}/3).`;
  }
  if (mode === 'remove') {
    return pinned.length === 0 ? 'No hay telemetrías ancladas todavía.' : 'Elige qué telemetría quitar de la pantalla principal.';
  }
  return pinned.length === 0 ? 'No hay telemetrías ancladas para modificar.' : 'Cambia cualquiera de tus telemetrías ancladas por otra del catálogo.';
}

/**
 * Left meta cell: <span><b>{name}</b><br><span class="tlm-option-meta">{text}</span></span>.
 * @param {ResolvedMeta} meta
 * @param {string} text
 * @returns {HTMLElement}
 */
function optionMeta(meta, text) {
  const wrap = document.createElement('span');
  wrap.appendChild(el('b', undefined, meta.name));
  wrap.appendChild(document.createElement('br'));
  wrap.appendChild(el('span', 'tlm-option-meta', text));
  return wrap;
}

/**
 * Add/remove option row: meta cell + action button with the right data-hook.
 * @param {ResolvedMeta} meta
 * @param {'add'|'remove'} mode
 * @returns {HTMLElement}
 */
function pickRow(meta, mode) {
  const row = el('li', 'tlm-option-row');
  row.appendChild(optionMeta(meta, metaLine(meta)));
  const btn = el('button', mode === 'remove' ? 'danger' : undefined, mode === 'remove' ? 'Quitar' : 'Añadir');
  if (mode === 'remove') btn.dataset.removeKey = meta.did;
  else btn.dataset.addKey = meta.did;
  row.appendChild(btn);
  return row;
}

/**
 * <select class="tlm-select" data-idx> of [current].concat(disponibles) options.
 * @param {string} current
 * @param {number} idx
 * @param {string[]} disponibles
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
 * @returns {HTMLSelectElement}
 */
function modifySelect(current, idx, disponibles, resolve) {
  const select = /** @type {HTMLSelectElement} */ (el('select', 'tlm-select'));
  select.dataset.idx = String(idx);
  for (const did of [current].concat(disponibles)) {
    const m = resolve(did);
    const opt = /** @type {HTMLOptionElement} */ (el('option', undefined, m ? m.name : did));
    opt.value = did;
    if (did === current) opt.selected = true;
    select.appendChild(opt);
  }
  return select;
}

/**
 * Modify row (one per pinned DID): current-slot label + select + Aplicar button.
 * @param {ResolvedMeta} meta
 * @param {number} idx
 * @param {string[]} disponibles
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
 * @returns {HTMLElement}
 */
function modifyRow(meta, idx, disponibles, resolve) {
  const row = el('li', 'tlm-option-row');
  row.appendChild(optionMeta(meta, `Actualmente en la ranura ${idx + 1}`));
  row.appendChild(modifySelect(meta.did, idx, disponibles, resolve));
  const btn = el('button', undefined, 'Aplicar');
  btn.dataset.applyIdx = String(idx);
  row.appendChild(btn);
  return row;
}

/**
 * Populate the <ul> list with the rows for a given mode.
 * @param {HTMLElement} list
 * @param {TlmMode} mode
 * @param {string[]} pinned
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
 * @param {string[]} disponibles
 * @returns {void}
 */
function fillTlmList(list, mode, pinned, resolve, disponibles) {
  if (mode === 'add' && disponibles.length && pinned.length < MAX_WIDGETS) {
    for (const did of disponibles) { const m = resolve(did); if (m) list.appendChild(pickRow(m, 'add')); }
  } else if (mode === 'remove') {
    for (const did of pinned) { const m = resolve(did); if (m) list.appendChild(pickRow(m, 'remove')); }
  } else if (mode === 'modify') {
    pinned.forEach((did, idx) => { const m = resolve(did); if (m) list.appendChild(modifyRow(m, idx, disponibles, resolve)); });
  }
}

/**
 * Build title+sub+list of the modal for a mode. Pure: receives pinned and the
 * resolver; touches neither localStorage nor the global DOM. Rows carry data-hooks
 * for home.js to delegate clicks (data-add-key / data-remove-key / data-apply-idx).
 * @param {TlmMode} mode
 * @param {string[]} pinned
 * @param {(did:string)=>(ResolvedMeta|undefined)} resolve
 * @param {ReadonlyArray<string>} allDids - Object.keys(DISPLAY_META).
 * @returns {TlmModel}
 */
export function renderTlmModalBody(mode, pinned, resolve, allDids) {
  const disponibles = allDids.filter((d) => pinned.indexOf(d) === -1);
  const list = el('ul', 'tlm-option-list');
  fillTlmList(list, mode, pinned, resolve, disponibles);
  return { title: TLM_TITLE[mode], sub: tlmSub(mode, pinned, disponibles), list };
}
