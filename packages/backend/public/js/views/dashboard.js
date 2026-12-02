/**
 * Dashboard (Telemetría) view: pure viewmodel mapping + pure card render + IO wiring.
 * Render/map is pure & unit-tested; initDashboardView is IO/side-effecting (manual-verify).
 */

import * as api from '../api_client.js';
import { SENSOR_CATALOG } from '../sensor_catalog.js';
import { createPoller } from '../polling.js';
import { createChart } from '../chart.js';
import { renderBooleanIndicator } from '../boolean_indicator.js';

/**
 * @typedef {import('../sensor_catalog.js').CatalogEntry} CatalogEntry
 * @typedef {import('../api_client.js').SensorReadingResponseDTO} SensorReadingResponseDTO
 */

/**
 * @typedef {Object} SensorViewModel
 * @property {string} did
 * @property {string} name
 * @property {'LINEAR'|'BITFIELD'} kind
 * @property {'ok'|'nodata'|'error'} status
 * @property {number|null} value
 * @property {string} unit
 * @property {[number, number]|null} range
 * @property {boolean|null} withinRange
 * @property {number|null} fraction
 * @property {boolean|null} on
 * @property {string|null} message
 */

/**
 * Clamp a number to the [0, 1] range.
 * @param {number} n
 * @returns {number}
 */
function clamp01(n) {
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

/**
 * Build a degraded view model (nodata/error) sharing catalog fields.
 * @param {CatalogEntry} entry
 * @param {'nodata'|'error'} status
 * @param {string} message
 * @returns {SensorViewModel}
 */
function degradedVm(entry, status, message) {
  return {
    did: entry.did, name: entry.name, kind: entry.kind, status, message,
    value: null, unit: entry.unit, range: null, withinRange: null,
    fraction: null, on: null,
  };
}

/**
 * Pure map of (catalog entry, reading | null | Error) → view model.
 * @param {CatalogEntry} entry
 * @param {SensorReadingResponseDTO|null|Error} reading
 * @returns {SensorViewModel}
 */
export function toSensorViewModel(entry, reading) {
  if (reading == null) return degradedVm(entry, 'nodata', 'Sin datos');
  if (reading instanceof Error) {
    return reading.status === 503
      ? degradedVm(entry, 'nodata', 'Backend no disponible')
      : degradedVm(entry, 'error', 'Error de lectura');
  }
  const base = {
    did: entry.did, name: entry.name, kind: entry.kind, status: 'ok',
    message: null, unit: reading.unit, value: reading.value,
    withinRange: reading.withinRange,
  };
  if (entry.kind === 'BITFIELD') {
    return { ...base, on: reading.value !== 0, range: null, fraction: null };
  }
  const [min, max] = reading.range;
  const fraction = max === min ? 0 : clamp01((reading.value - min) / (max - min));
  return { ...base, on: null, range: reading.range, fraction };
}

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
 * Build the LINEAR gauge subtree for an ok view model.
 * @param {SensorViewModel} vm
 * @returns {HTMLElement}
 */
function renderGauge(vm) {
  const mod = vm.withinRange === true ? 'sensor-gauge--in' : 'sensor-gauge--out';
  const gauge = el('div', `sensor-gauge ${mod}`);
  gauge.dataset.fraction = String(vm.fraction);
  const fill = el('div', 'sensor-gauge__fill');
  fill.style.width = `${Math.round(vm.fraction * 100)}%`;
  gauge.appendChild(fill);
  return gauge;
}

/**
 * Build a sensor card element from a view model (pure; no IO, no globals).
 * @param {SensorViewModel} vm
 * @returns {HTMLElement}
 */
export function renderSensorCard(vm) {
  const root = el('article', `sensor-card sensor-card--${vm.kind.toLowerCase()}`);
  root.dataset.did = vm.did;
  root.dataset.status = vm.status;
  root.appendChild(el('h3', 'sensor-card__name', vm.name));
  if (vm.status !== 'ok') {
    root.appendChild(el('p', 'sensor-card__degraded', vm.message));
    return root;
  }
  if (vm.kind === 'BITFIELD') {
    root.appendChild(renderBooleanIndicator(vm.on));
    return root;
  }
  root.appendChild(el('div', 'sensor-card__value', `${vm.value} ${vm.unit}`));
  root.appendChild(renderGauge(vm));
  const chart = el('div', 'sensor-chart');
  chart.dataset.did = vm.did;
  root.appendChild(chart);
  return root;
}

/**
 * Wire the dashboard: build cards, per-sensor pollers, interval selector,
 * pause/resume, degradation. IO/side-effecting — verified manually, not unit-tested.
 * @param {HTMLElement} root - the #dashboard section element.
 * @returns {void}
 */
export function initDashboardView(root) {
  const cardsEl = root.querySelector('#dashboard-cards');
  const intervalEl = /** @type {HTMLSelectElement|null} */ (root.querySelector('#dashboard-interval'));
  const pauseBtn = root.querySelector('#dashboard-pause');
  if (!cardsEl) return;

  /**
   * @typedef {{ entry: CatalogEntry, chart: (import('../chart.js').Chart|null) }} DashboardEntryState
   */
  /** @type {Map<string, DashboardEntryState>} per-DID card + live-chart state */
  const state = new Map();

  const hasUPlot = typeof globalThis.uPlot !== 'undefined';

  /**
   * Patch a present LINEAR-ok card's value + gauge in place, leaving its live
   * chart mount (and accumulated sliding window) untouched.
   * @param {HTMLElement} card
   * @param {SensorViewModel} vm
   */
  const patchLinearCard = (card, vm) => {
    const value = card.querySelector('.sensor-card__value');
    if (value) value.textContent = `${vm.value} ${vm.unit}`;
    const gauge = card.querySelector('.sensor-gauge');
    if (!gauge) return;
    gauge.className = `sensor-gauge ${vm.withinRange === true ? 'sensor-gauge--in' : 'sensor-gauge--out'}`;
    gauge.dataset.fraction = String(vm.fraction);
    const fill = gauge.querySelector('.sensor-gauge__fill');
    if (fill) fill.style.width = `${Math.round(vm.fraction * 100)}%`;
  };

  /**
   * Apply a reading to a sensor. For a continuing LINEAR-ok stream, patches the
   * card in place and pushes to the SAME chart (sliding window accumulates); on
   * any status/shape change, rebuilds the card and manages the chart lifecycle —
   * the chart is created once per stream and destroyed before replacing (no leak).
   * @param {CatalogEntry} entry
   * @param {SensorReadingResponseDTO|null|Error} reading
   */
  const applyReading = (entry, reading) => {
    const vm = toSensorViewModel(entry, reading);
    const st = state.get(entry.did);
    const existing = cardsEl.querySelector(`.sensor-card[data-did="${entry.did}"]`);
    if (existing && st && st.chart && vm.kind === 'LINEAR' && vm.status === 'ok' && existing.dataset.status === 'ok') {
      patchLinearCard(existing, vm);
      st.chart.push(Date.now(), vm.value);
      return;
    }
    const card = renderSensorCard(vm);
    if (existing) existing.replaceWith(card);
    else cardsEl.appendChild(card);
    if (st && st.chart) { st.chart.destroy(); st.chart = null; }
    if (st && hasUPlot && vm.kind === 'LINEAR' && vm.status === 'ok') {
      const mount = card.querySelector('.sensor-chart');
      if (mount) {
        st.chart = createChart(mount, { range: vm.range, label: entry.name });
        st.chart.push(Date.now(), vm.value);
      }
    }
  };

  for (const entry of SENSOR_CATALOG) {
    state.set(entry.did, { entry, chart: null });
    applyReading(entry, null);
  }

  const onTick = async () => {
    for (const entry of SENSOR_CATALOG) {
      try {
        const dto = await api.readSensor(entry.did);
        applyReading(entry, dto);
      } catch (err) {
        applyReading(entry, err);
      }
    }
  };

  const poller = createPoller({ intervalMs: intervalEl ? Number(intervalEl.value) : 2000, onTick });

  if (intervalEl) {
    intervalEl.addEventListener('change', () => poller.setInterval(Number(intervalEl.value)));
  }
  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      if (poller.isRunning()) {
        poller.stop();
        for (const st of state.values()) if (st.chart) st.chart.reset();
        pauseBtn.textContent = 'Reanudar';
      } else {
        poller.start();
        pauseBtn.textContent = 'Pausar';
      }
    });
  }

  poller.start();
}

window.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('dashboard');
  if (root) initDashboardView(root);
});
