/**
 * Home (Bienvenida) view: pure render functions + chip wiring + IO init.
 * Render/map is pure & unit-tested; initHomeView is IO/side-effecting (manual-verify).
 * Pure consumer: all data comes from VEHICLE_INFO / SENSOR_CATALOG / api_client.
 */

import * as api from '../api_client.js';
import { VEHICLE_INFO } from '../vehicle_info.js';
import { SENSOR_CATALOG } from '../sensor_catalog.js';
import { applyConnPillState, applyHeroBadge, syncConnUi } from './topnav.js';
import {
  loadPinned, savePinned, getDisplayMeta, DISPLAY_META, MAX_WIDGETS, PINNED_CHANGED_EVENT,
} from '../sensor_display_catalog.js';
import { buildWidgetsGrid, mountLineWidget, renderTlmModalBody } from './widgets_grid.js';
import { renderGauge } from '../gauge.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';
import { createPoller } from '../polling.js';

/**
 * @typedef {import('../vehicle_info.js').VehicleInfo} VehicleInfo
 * @typedef {import('../sensor_catalog.js').CatalogEntry} CatalogEntry
 * @typedef {import('../api_client.js').DeviceDTO} DeviceDTO
 */

/** Título/tooltip del botón de borrado de DTC (bloqueado hasta backend Modo 03/04). */
const CLEAR_DTC_TITLE =
  'Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía';

/** Texto del estado vacío del panel de alertas (RF7). */
const ALERTS_EMPTY_TEXT = 'Sin códigos activos. Todo en rango.';

/** Iconos decorativos de las quick actions (SVG estático). */
const ICON_CONNECT =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 2L18 7.5L12 12L18 16.5L12 22V12L6 16.5V7.5L12 12V2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
const ICON_PAIR =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><circle cx="7" cy="12" r="3.2" stroke="currentColor" stroke-width="1.6"/><circle cx="17" cy="12" r="3.2" stroke="currentColor" stroke-width="1.6"/><path d="M10.2 12H13.8" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2 2"/></svg>';
const ICON_DTC =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="M12 3L21 19H3L12 3Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 9.5V13.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="16.2" r="0.9" fill="currentColor"/></svg>';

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
 * Build the vehicle info card (pure; no IO, no globals).
 * @param {VehicleInfo} info
 * @returns {HTMLElement} <article class="vehicle-card"> ...
 */
export function renderVehicleCard(info) {
  const card = el('article', 'vehicle-card');
  card.appendChild(el('h3', 'vehicle-card__title', 'Información del vehículo'));
  card.appendChild(el('span', 'vehicle-card__make', info.make));
  card.appendChild(el('span', 'vehicle-card__model', info.model));
  card.appendChild(el('span', 'vehicle-card__platform', info.platform));
  return card;
}

/**
 * True iff devices is an array with ≥1 element whose status === 'connected'.
 * @param {DeviceDTO[]|null|undefined} devices
 * @returns {boolean} never throws.
 */
export function isAnyConnected(devices) {
  return Array.isArray(devices) && devices.some((d) => d && d.status === 'connected');
}

/**
 * Pure map of device list → home connection status element.
 * null/undefined/non-array → "Desconocido"; else connected/disconnected.
 * @param {DeviceDTO[]|null|undefined} devices
 * @returns {HTMLElement} <div id="home-connection" ...> (never throws).
 */
export function renderConnectionStatus(devices) {
  let state, label;
  if (!Array.isArray(devices)) {
    state = 'unknown';
    label = 'Desconocido';
  } else if (isAnyConnected(devices)) {
    state = 'connected';
    label = 'Conectado';
  } else {
    state = 'disconnected';
    label = 'Desconectado';
  }
  const node = el('div', `home-connection home-connection--${state}`, label);
  node.id = 'home-connection';
  node.setAttribute('role', 'status');
  return node;
}

/**
 * Build one sensor-menu item (pure).
 * @param {CatalogEntry} entry
 * @returns {HTMLElement}
 */
function renderSensorItem(entry) {
  const item = el('li', 'sensor-menu__item');
  item.dataset.did = entry.did;
  item.appendChild(el('span', 'sensor-menu__name', entry.name));
  item.appendChild(el('span', 'sensor-menu__unit', entry.unit));
  return item;
}

/**
 * Build the sensor menu list (pure; one <li> per entry, in order).
 * @param {ReadonlyArray<CatalogEntry>} catalog
 * @returns {HTMLElement} <ul class="sensor-menu"> ...
 */
export function renderSensorMenu(catalog) {
  const list = el('ul', 'sensor-menu');
  for (const entry of catalog) list.appendChild(renderSensorItem(entry));
  return list;
}

/**
 * Build the 3D-model slot with a text fallback (pure; no asset dependency).
 * #vehicle-3d-slot is a FROZEN contract for SPEC 0016.
 * @returns {HTMLElement} <div id="vehicle-3d-slot" ...>
 */
export function renderVehicle3dSlot() {
  const slot = el('div', 'vehicle-3d-slot');
  slot.id = 'vehicle-3d-slot';
  const fallback = el('div', 'vehicle-3d-slot__fallback');
  const placeholder = el('div', 'vehicle-3d-slot__placeholder');
  placeholder.setAttribute('aria-hidden', 'true');
  fallback.appendChild(placeholder);
  fallback.appendChild(el('span', 'vehicle-3d-slot__label', 'Modelo 3D — próximamente'));
  slot.appendChild(fallback);
  return slot;
}

/**
 * Build the home nav cards (pure; native hash anchors, app.js routes them).
 * @returns {HTMLElement} <nav class="home-nav" ...>
 */
export function renderNavCards() {
  const nav = el('nav', 'home-nav');
  nav.setAttribute('aria-label', 'Accesos');
  const devicesCard = el('a', 'home-nav__card', 'Dispositivos');
  devicesCard.setAttribute('href', '#devices');
  devicesCard.dataset.navCard = 'devices';
  const telemetryCard = el('a', 'home-nav__card', 'Telemetría');
  telemetryCard.setAttribute('href', '#dashboard');
  telemetryCard.dataset.navCard = 'dashboard';
  nav.appendChild(devicesCard);
  nav.appendChild(telemetryCard);
  return nav;
}

/**
 * One meta chip: "<label> <b>value</b>" (value always via textContent).
 * @param {string} label
 * @param {string} value
 * @returns {HTMLElement}
 */
function metaChip(label, value) {
  const chip = el('span', 'meta-chip', `${label} `);
  chip.appendChild(el('b', undefined, value));
  return chip;
}

/**
 * Hero badge (link state) with a preserved .pulse-dot and a .hero-badge-label span.
 * @returns {HTMLElement} <div class="hero-badge" id="hero-badge" data-state="disconnected">
 */
function renderHeroBadge() {
  const badge = el('div', 'hero-badge');
  badge.id = 'hero-badge';
  badge.dataset.state = 'disconnected';
  const dot = el('span', 'pulse-dot');
  dot.setAttribute('aria-hidden', 'true');
  badge.appendChild(dot);
  badge.appendChild(el('span', 'hero-badge-label', 'Sin enlace'));
  return badge;
}

/** Silueta decorativa del hero: wireframe real del vehículo, imagen estática sin datos. */
function renderHeroSilhouette() {
  const img = /** @type {HTMLImageElement} */ (el('img', 'hero-silhouette'));
  img.src = '/img/vehicles/seat-ibiza-6f-wireframe.png';
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  return img;
}

/**
 * Widget hero del vehículo con datos REALES. Título = `${make} ${model}`.
 * Meta chips: Plataforma=<info.platform>, VIN=—, Matrícula=—. Incluye #hero-badge
 * (data-state="disconnected", .hero-badge-label "Sin enlace") y la silueta decorativa.
 * @param {VehicleInfo} info
 * @returns {HTMLElement} <article class="hero-widget" id="hero-widget"> (CA3)
 */
export function renderHero(info) {
  const widget = el('article', 'hero-widget');
  widget.id = 'hero-widget';
  widget.appendChild(renderHeroSilhouette());
  const content = el('div', 'hero-content');
  content.appendChild(el('span', 'hero-eyebrow', 'Vehículo detectado'));
  content.appendChild(el('h1', 'hero-title', `${info.make} ${info.model}`));
  const meta = el('div', 'hero-meta');
  meta.append(metaChip('Plataforma', info.platform), metaChip('VIN', '—'), metaChip('Matrícula', '—'));
  content.appendChild(meta);
  widget.appendChild(content);
  widget.appendChild(renderHeroBadge());
  return widget;
}

/** Definiciones fijas de las 2 health cards (no hay DID real → nodata permanente). */
export const HEALTH_CARDS = Object.freeze([
  { id: 'battery', label: 'Voltaje de batería' },
  { id: 'coolant', label: 'Temperatura del refrigerante' },
]);

/**
 * Health head: label + status chip (color class only for ok/warn/danger).
 * @param {string} label
 * @param {'ok'|'warn'|'danger'|'nodata'} status
 * @param {string} statusLabel
 * @returns {HTMLElement}
 */
function renderHealthHead(label, status, statusLabel) {
  const head = el('div', 'health-head');
  head.appendChild(el('span', 'health-label', label));
  const chip = el('span', 'health-status', statusLabel);
  if (status !== 'nodata') chip.classList.add(status);
  head.appendChild(chip);
  return head;
}

/**
 * Health value: "<value>" plus a .unit span when a real unit exists.
 * @param {string} value
 * @param {string} [unit]
 * @returns {HTMLElement}
 */
function renderHealthValue(value, unit) {
  const node = el('div', 'health-value mono');
  node.appendChild(document.createTextNode(value));
  if (unit) node.appendChild(el('span', 'unit', unit));
  return node;
}

/**
 * Health card en el patrón de estado de SPEC 0014. Para status 'nodata':
 * .health-status con texto "Sin datos" (sin clase ok/warn/danger), valor "—"
 * (NUNCA un número inventado, CA4), barra a width:0%. `status`/`value` quedan
 * parametrizados para el día que exista un DID real (ok/warn/danger).
 * @param {{id:string,label:string}} def
 * @param {'ok'|'warn'|'danger'|'nodata'} [status='nodata']
 * @param {{ value?: string, unit?: string, fraction?: number, statusLabel?: string }} [data]
 * @returns {HTMLElement} <article class="health-card" data-health="{id}" data-status="{status}">
 */
export function renderHealthCard(def, status, data) {
  const st = status || 'nodata';
  const d = data || {};
  const card = el('article', 'health-card');
  card.dataset.health = def.id;
  card.dataset.status = st;
  const statusLabel = d.statusLabel || (st === 'nodata' ? 'Sin datos' : st);
  const value = st === 'nodata' || d.value == null ? '—' : d.value;
  const fraction = st === 'nodata' || typeof d.fraction !== 'number' ? 0 : d.fraction;
  card.appendChild(renderHealthHead(def.label, st, statusLabel));
  card.appendChild(renderHealthValue(value, st === 'nodata' ? undefined : d.unit));
  const bar = el('div', 'health-bar');
  const fill = el('span');
  fill.style.width = `${Math.round(fraction * 100)}%`;
  bar.appendChild(fill);
  card.appendChild(bar);
  return card;
}

/**
 * Contenedor .health-cards con las 2 cards en nodata.
 * @returns {HTMLElement}
 */
export function renderHealthCards() {
  const container = el('div', 'health-cards');
  for (const def of HEALTH_CARDS) container.appendChild(renderHealthCard(def, 'nodata'));
  return container;
}

/**
 * Etiqueta bold del botón conectar según conexión real.
 * @param {DeviceDTO[]|null} devices
 * @returns {string} isAnyConnected(devices) ? 'Dispositivo conectado' : 'Reconectar dispositivo'
 */
export function connectButtonLabel(devices) {
  return isAnyConnected(devices) ? 'Dispositivo conectado' : 'Reconectar dispositivo';
}

/**
 * One quick-action button: icon + <b>label</b> + <small>subtitle</small>.
 * @param {string} id
 * @param {string} variant - primary | ghost | danger
 * @param {string} icon - static SVG markup
 * @param {string} label
 * @param {string} subtitle
 * @returns {HTMLButtonElement}
 */
function actionButton(id, variant, icon, label, subtitle) {
  const btn = /** @type {HTMLButtonElement} */ (el('button', `action-btn ${variant}`));
  btn.id = id;
  btn.type = 'button';
  const iconSpan = el('span', 'action-icon');
  iconSpan.setAttribute('aria-hidden', 'true');
  iconSpan.appendChild(staticMarkup(icon));
  const lbl = el('span', 'action-label');
  lbl.appendChild(el('b', undefined, label));
  lbl.appendChild(el('small', undefined, subtitle));
  btn.append(iconSpan, lbl);
  return btn;
}

/**
 * Quick actions (3 botones). btn-connect (primary, label = connectButtonLabel),
 * btn-pair (ghost), btn-clear-dtc (danger, DISABLED + title explicativo, CA5).
 * @param {DeviceDTO[]|null} devices
 * @returns {HTMLElement} <section class="actions"> con .actions-inner
 */
export function renderQuickActions(devices) {
  const section = el('section', 'actions');
  const inner = el('div', 'actions-inner');
  inner.appendChild(
    actionButton('btn-connect', 'primary', ICON_CONNECT, connectButtonLabel(devices), 'Reconecta el transporte OBD-II'),
  );
  inner.appendChild(
    actionButton('btn-pair', 'ghost', ICON_PAIR, 'Emparejar nuevo OBD', 'Buscar otra centralita cercana'),
  );
  const dtc = actionButton('btn-clear-dtc', 'danger', ICON_DTC, 'Borrar códigos de error (DTC)', 'No disponible — requiere Modo 03/04');
  dtc.disabled = true;
  dtc.title = CLEAR_DTC_TITLE;
  inner.appendChild(dtc);
  section.appendChild(inner);
  return section;
}

/**
 * Panel de alertas en estado VACÍO permanente (RF7): head "Alertas recientes del
 * motor" + count "0"; .alert-empty visible con "Sin códigos activos. Todo en rango.".
 * Cero filas, cero datos falsos.
 * @returns {HTMLElement} <article class="panel panel-alerts">
 */
export function renderAlertsPanel() {
  const panel = el('article', 'panel panel-alerts');
  const head = el('div', 'panel-head');
  head.appendChild(el('h3', undefined, 'Alertas recientes del motor'));
  head.appendChild(el('span', 'alert-count mono', '0'));
  panel.appendChild(head);
  panel.appendChild(el('ul', 'alert-list'));
  panel.appendChild(el('div', 'alert-empty', ALERTS_EMPTY_TEXT));
  return panel;
}

/**
 * Id del dispositivo a (re)conectar: favorito → conectado → primero → null.
 * @param {DeviceDTO[]|null} devices
 * @returns {string|null} nunca lanza.
 */
export function pickActiveDeviceId(devices) {
  if (!Array.isArray(devices) || devices.length === 0) return null;
  const favorite = devices.find((d) => d && d.isFavorite);
  if (favorite) return favorite.id;
  const connected = devices.find((d) => d && d.status === 'connected');
  if (connected) return connected.id;
  const first = devices[0];
  return first && first.id != null ? first.id : null;
}

/**
 * Invoca connectDeviceTransport(id) del dispositivo activo. Si no hay id, no llama
 * y resuelve null. (Objetivo de CA6, con api_client mockeado.)
 * @param {typeof import('../api_client.js')} apiModule
 * @param {DeviceDTO[]|null} devices
 * @returns {Promise<unknown>}
 */
export function connectActiveDevice(apiModule, devices) {
  const id = pickActiveDeviceId(devices);
  if (id == null) return Promise.resolve(null);
  return apiModule.connectDeviceTransport(id);
}

/** Toolbar buttons of the pinned-telemetry section (id → label). */
const TLM_TOOLBAR = Object.freeze([
  { id: 'btn-add-telemetry', text: 'Añadir' },
  { id: 'btn-remove-telemetry', text: 'Quitar' },
  { id: 'btn-edit-telemetry', text: 'Modificar' },
]);

/** Static modal skeleton (data filled at open time via textContent). */
const TLM_MODAL_HTML =
  '<div class="modal modal-wide">' +
    '<div class="modal-head"><h3 id="tlm-title"></h3>' +
    '<button class="modal-close" id="tlm-close" aria-label="Cerrar">✕</button></div>' +
    '<p class="modal-sub" id="tlm-sub"></p>' +
    '<ul class="tlm-option-list" id="tlm-body"></ul>' +
  '</div>';

/**
 * Pinned-telemetry section: section-head (title + toolbar) + widgets grid.
 * @param {string[]} pinned
 * @returns {HTMLElement} <section class="panel-free">
 */
function renderTelemetrySection(pinned) {
  const section = el('section', 'panel-free');
  const head = el('div', 'section-head');
  head.appendChild(el('h2', undefined, 'Telemetría anclada'));
  const toolbar = el('div', 'telemetry-toolbar');
  for (const b of TLM_TOOLBAR) {
    const btn = /** @type {HTMLButtonElement} */ (el('button', 'tlm-btn', b.text));
    btn.id = b.id;
    btn.type = 'button';
    toolbar.appendChild(btn);
  }
  head.appendChild(toolbar);
  section.append(head, buildWidgetsGrid(pinned, getDisplayMeta));
  return section;
}

/**
 * Inject the telemetry modal backdrop into document.body once (idempotent).
 * @returns {HTMLElement} the #tlm-backdrop element.
 */
function ensureTlmModal() {
  const existing = document.getElementById('tlm-backdrop');
  if (existing) return existing;
  const backdrop = el('div', 'modal-backdrop');
  backdrop.id = 'tlm-backdrop';
  backdrop.hidden = true;
  const tpl = document.createElement('template');
  tpl.innerHTML = TLM_MODAL_HTML;
  backdrop.appendChild(tpl.content);
  document.body.appendChild(backdrop);
  return backdrop;
}

/**
 * Compose the full Home body into `body`
 * (hero + actions + telemetry + legacy grid + alerts).
 * @param {HTMLElement} body
 * @returns {void}
 */
function composeHomeBody(body) {
  const heroInner = el('div', 'hero-inner');
  heroInner.append(renderHero(VEHICLE_INFO), renderHealthCards());
  const legacyGrid = el('div', 'home-legacy-grid');
  legacyGrid.append(
    renderVehicle3dSlot(),
    renderConnectionStatus(null),
    renderNavCards(),
    renderSensorMenu(SENSOR_CATALOG),
    renderVehicleCard(VEHICLE_INFO),
  );
  body.replaceChildren(
    heroInner,
    renderQuickActions(null),
    renderTelemetrySection(loadPinned()),
    legacyGrid,
    renderAlertsPanel(),
  );
}

/**
 * The "Reconectar" quick action: mark connecting, drive the real transport, then
 * re-derive the pill/badge from #connection-status. No setTimeout (CA6).
 * @param {DeviceDTO[]|null} devices
 * @returns {Promise<void>}
 */
async function onConnectClick(devices) {
  applyConnPillState(document.getElementById('conn-pill'), 'connecting');
  applyHeroBadge(document.getElementById('hero-badge'), 'connecting');
  try {
    await connectActiveDevice(api, devices);
  } catch {
    /* keep the view alive; final syncConnUi re-derives the real state */
  } finally {
    syncConnUi(document.getElementById('connection-status'), document);
  }
}

/**
 * Wire the quick-action buttons under `root` for the given device list.
 * btn-clear-dtc stays disabled (no handler).
 * @param {HTMLElement} root
 * @param {DeviceDTO[]|null} devices
 * @returns {void}
 */
function wireQuickActions(root, devices) {
  const connectBtn = root.querySelector('#btn-connect');
  if (connectBtn) connectBtn.addEventListener('click', () => onConnectClick(devices));
  const pairBtn = root.querySelector('#btn-pair');
  if (pairBtn) pairBtn.addEventListener('click', () => { location.hash = '#devices'; });
}

/**
 * After listDevices resolves (or rejects → null): refresh the home-connection
 * chip and re-render + rewire the quick actions with the real device list.
 * @param {HTMLElement} body
 * @param {DeviceDTO[]|null} devices
 * @returns {void}
 */
function onDevicesLoaded(body, devices) {
  document.getElementById('home-connection')?.replaceWith(renderConnectionStatus(devices));
  const oldActions = body.querySelector('.actions');
  if (oldActions) {
    oldActions.replaceWith(renderQuickActions(devices));
    wireQuickActions(body, devices);
  }
}

/**
 * Delegate sensor-menu clicks: jump to #dashboard and scroll to the sensor card.
 * @param {HTMLElement} root
 * @returns {void}
 */
function wireSensorMenu(root) {
  const menu = root.querySelector('.sensor-menu');
  if (!menu) return;
  menu.addEventListener('click', (event) => {
    const item = event.target.closest('.sensor-menu__item');
    if (!item) return;
    const did = item.dataset.did;
    location.hash = '#dashboard';
    const card = document.querySelector(`.sensor-card[data-did="${did}"]`);
    if (card && typeof card.scrollIntoView === 'function') card.scrollIntoView();
  });
}

/**
 * Wire the pinned-telemetry grid + modal + single poller. IO/side-effecting —
 * verified manually, not unit-tested. destroyCharts() ALWAYS runs before the grid
 * is rebuilt so no uPlot instance leaks on pin/unpin/modify (LESSONS §12).
 * @param {HTMLElement} body - the #home-body container.
 * @returns {void}
 */
function initTelemetryWidgets(body) {
  const backdrop = ensureTlmModal();
  const charts = new Map();
  let pinned = loadPinned();
  let currentMode = 'add';

  /** @param {string} did @returns {Element|null} */
  const cardFor = (did) => body.querySelector(`.widget-card[data-widget="${did}"]`);

  /** Destroy + drop every live chart (no leak). */
  const destroyCharts = () => {
    for (const chart of charts.values()) chart.destroy();
    charts.clear();
  };

  /** @param {HTMLElement} grid Mount a real line chart per pinned line DID. */
  const mountLineCharts = (grid) => {
    for (const did of pinned) {
      const meta = getDisplayMeta(did);
      if (!meta || meta.vizKind !== 'line') continue;
      const mount = /** @type {HTMLElement|null} */ (grid.querySelector(`.widget-chart[data-did="${did}"]`));
      if (mount) charts.set(did, mountLineWidget(mount, meta));
    }
  };

  /** Rebuild the grid from `pinned`; destroy charts FIRST, then remount lines. */
  const rebuildGrid = () => {
    destroyCharts();
    const grid = buildWidgetsGrid(pinned, getDisplayMeta);
    body.querySelector('#widgetsGrid')?.replaceWith(grid);
    mountLineCharts(grid);
  };

  /** @param {import('../sensor_display_catalog.js').ResolvedMeta} meta @param {number} value */
  const applyLine = (meta, value) => {
    charts.get(meta.did)?.push(Date.now(), value);
    const b = cardFor(meta.did)?.querySelector('.widget-value b');
    if (b) b.textContent = String(value);
  };

  /** @param {import('../sensor_display_catalog.js').ResolvedMeta} meta @param {number} value */
  const applyReading = (meta, value) => {
    if (meta.vizKind === 'line') return applyLine(meta, value);
    if (meta.vizKind === 'gauge') return cardFor(meta.did)?.querySelector('.gauge-wrap')?.replaceWith(renderGauge(meta, value));
    return cardFor(meta.did)?.querySelector('.sensor-bitfield')?.replaceWith(renderBooleanIndicator(value !== 0));
  };

  /** Poll every pinned DID; 503/errors leave the widget in its no-data state. */
  const onTick = async () => {
    for (const did of pinned) {
      const meta = getDisplayMeta(did);
      if (!meta) continue;
      try { applyReading(meta, (await api.readSensor(did)).value); } catch { /* keep no-data */ }
    }
  };

  /** @param {import('./widgets_grid.js').TlmMode} mode Open the modal in a mode. */
  const openModal = (mode) => {
    currentMode = mode;
    const m = renderTlmModalBody(mode, pinned, getDisplayMeta, Object.keys(DISPLAY_META));
    backdrop.querySelector('#tlm-title').textContent = m.title;
    backdrop.querySelector('#tlm-sub').textContent = m.sub;
    backdrop.querySelector('#tlm-body').replaceChildren(...m.list.childNodes);
    backdrop.hidden = false;
  };

  /** @param {MouseEvent} event Delegate add/remove/modify clicks in the modal body. */
  const onModalClick = (event) => {
    const t = /** @type {HTMLElement} */ (event.target);
    const add = t.closest('[data-add-key]');
    if (add && currentMode === 'add' && pinned.length < MAX_WIDGETS) {
      pinned.push(add.dataset.addKey); savePinned(pinned); rebuildGrid(); return openModal('add');
    }
    const rm = t.closest('[data-remove-key]');
    if (rm && currentMode === 'remove') {
      const i = pinned.indexOf(rm.dataset.removeKey);
      if (i !== -1) pinned.splice(i, 1);
      savePinned(pinned); rebuildGrid(); return openModal('remove');
    }
    const apply = t.closest('[data-apply-idx]');
    if (apply && currentMode === 'modify') applyModify(Number(apply.dataset.applyIdx), apply);
  };

  /** @param {number} idx @param {Element} btn Apply a modify-row select change. */
  const applyModify = (idx, btn) => {
    const select = /** @type {HTMLSelectElement|null} */ (btn.closest('.tlm-option-row')?.querySelector('.tlm-select'));
    const newKey = select && select.value;
    if (newKey && newKey !== pinned[idx]) { pinned[idx] = newKey; savePinned(pinned); rebuildGrid(); }
    openModal('modify');
  };

  body.querySelector('#btn-add-telemetry')?.addEventListener('click', () => openModal('add'));
  body.querySelector('#btn-remove-telemetry')?.addEventListener('click', () => openModal('remove'));
  body.querySelector('#btn-edit-telemetry')?.addEventListener('click', () => openModal('modify'));
  body.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest('[data-add-slot]')) openModal('add'); });
  backdrop.querySelector('#tlm-body').addEventListener('click', onModalClick);
  backdrop.querySelector('#tlm-close').addEventListener('click', () => { backdrop.hidden = true; });
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) backdrop.hidden = true; });

  // Advanced view (Avanzada→Home, one-way): re-read pinned + rebuild on notify.
  // rebuildGrid() destroys charts before remount, so no uPlot leak on this path.
  document.addEventListener(PINNED_CHANGED_EVENT, () => { pinned = loadPinned(); rebuildGrid(); });

  mountLineCharts(/** @type {HTMLElement} */ (body.querySelector('#widgetsGrid')));
  createPoller({ intervalMs: 2000, onTick }).start();
}

/**
 * Wire the Home view: build body, fill header chip, fetch connection status,
 * delegate sensor-menu clicks. IO/side-effecting — verified manually, not unit-tested.
 * @param {HTMLElement} root - the #home section element.
 * @returns {void}
 */
export function initHomeView(root) {
  const body = root.querySelector('#home-body') || root;
  composeHomeBody(body);
  wireQuickActions(body, null);
  initTelemetryWidgets(body);

  api
    .listDevices()
    .then((devices) => onDevicesLoaded(body, devices))
    .catch(() => onDevicesLoaded(body, null));

  wireSensorMenu(body);

  // Signal that #vehicle-3d-slot now exists so app.js can lazy-mount the 3D
  // viewer (SPEC 0016) without racing this view's DOM construction.
  document.dispatchEvent(new CustomEvent('home:rendered'));
}

window.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('home');
  if (root) initHomeView(root);
});
