/**
 * Devices view: pure render functions + delegated event wiring.
 * Render-and-events only; all HTTP goes through api_client.js.
 */

import * as api from '../api_client.js';

/**
 * @typedef {Object} DeviceDTO
 * @property {string} id
 * @property {string} address
 * @property {string} name
 * @property {'connected'|'disconnected'} status
 * @property {string|null} lastConnected
 * @property {boolean} isFavorite
 */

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
 * Build one device row element (pure; no side effects, no global lookups).
 * @param {DeviceDTO} device
 * @returns {HTMLElement} an <li class="device-row" data-id="{device.id}"> ...
 */
export function renderDeviceRow(device) {
  const row = el('li', 'device-row');
  row.dataset.id = device.id;
  row.appendChild(el('span', 'device-name', device.name));
  row.appendChild(el('span', 'device-address', device.address));
  const status = el('span', `device-status device-status--${device.status}`, device.status);
  row.appendChild(status);
  row.appendChild(el('span', 'device-last-connected', device.lastConnected ?? '—'));
  const fav = el('button', 'device-favorite', device.isFavorite ? '★' : '☆');
  fav.dataset.action = 'favorite';
  fav.dataset.id = device.id;
  fav.setAttribute('aria-pressed', String(device.isFavorite));
  row.appendChild(fav);
  row.appendChild(actionButton('device-reconnect', 'reconnect', 'Reconectar', device.id));
  row.appendChild(
    actionButton('device-connect-transport', 'connect-transport', 'Conectar transporte real', device.id)
  );
  row.appendChild(actionButton('device-delete', 'delete', 'Borrar', device.id));
  return row;
}

/**
 * Build an action <button> with data-action/data-id.
 * @param {string} cls
 * @param {string} action
 * @param {string} text
 * @param {string} id
 * @returns {HTMLButtonElement}
 */
function actionButton(cls, action, text, id) {
  const btn = /** @type {HTMLButtonElement} */ (el('button', cls, text));
  btn.dataset.action = action;
  btn.dataset.id = id;
  return btn;
}

/**
 * Replace container children with one row per device.
 * @param {DeviceDTO[]} devices
 * @param {HTMLElement} container - a <ul> the rows are appended into.
 * @returns {HTMLElement} the same container.
 */
export function renderDeviceList(devices, container) {
  container.replaceChildren();
  if (devices.length === 0) {
    container.appendChild(el('li', 'device-empty', 'No hay dispositivos.'));
    return container;
  }
  for (const device of devices) container.appendChild(renderDeviceRow(device));
  return container;
}

/**
 * Build a status/error banner element (pure).
 * @param {string} message
 * @param {'error'|'info'} [kind='error']
 * @returns {HTMLElement}
 */
export function renderMessage(message, kind = 'error') {
  const node = el('div', `device-message device-message--${kind}`, message);
  node.setAttribute('role', 'status');
  return node;
}

/**
 * Run an async IO handler with a disabled trigger + error surfacing.
 * @param {HTMLElement|null} btn - element to disable while in flight.
 * @param {HTMLElement} errorEl - region to render failures into.
 * @param {() => Promise<void>} fn
 * @returns {Promise<void>}
 */
async function withGuard(btn, errorEl, fn) {
  if (btn) btn.disabled = true;
  try {
    await fn();
  } catch (err) {
    errorEl.replaceChildren(renderMessage(err && err.message ? err.message : 'Error'));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/**
 * Wire the Devices view: initial load + delegated events.
 * @param {HTMLElement} root - the #devices section element.
 * @returns {void}
 */
export function initDevicesView(root) {
  const listEl = root.querySelector('#device-list');
  const formEl = root.querySelector('#device-form');
  const errorEl = root.querySelector('#device-error');
  const reconnectAllBtn = root.querySelector('#reconnect-all');

  const load = () =>
    withGuard(null, errorEl, async () => {
      const devices = await api.listDevices();
      renderDeviceList(devices, listEl);
      errorEl.replaceChildren();
    });

  if (formEl) {
    formEl.addEventListener('submit', (event) => {
      event.preventDefault();
      const submitBtn = formEl.querySelector('button[type="submit"]');
      withGuard(submitBtn, errorEl, async () => {
        const address = formEl.elements['address'].value;
        const name = formEl.elements['name'].value;
        const type = formEl.elements['type'].value;
        await api.createDevice({ address, name, type });
        formEl.reset();
        await load();
      });
    });
  }

  if (listEl) {
    listEl.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action]');
      if (!btn) return;
      const { action, id } = btn.dataset;
      withGuard(btn, errorEl, () => dispatchRowAction(action, id, btn, load));
    });
  }

  if (reconnectAllBtn) {
    reconnectAllBtn.addEventListener('click', () => {
      withGuard(reconnectAllBtn, errorEl, async () => {
        await api.reconnectAll();
        await load();
      });
    });
  }

  load();
}

/**
 * Dispatch a delegated row action to the matching api call.
 * @param {string} action
 * @param {string} id
 * @param {HTMLElement} btn - the clicked button (carries current favorite state).
 * @param {() => Promise<void>} load
 * @returns {Promise<void>}
 */
async function dispatchRowAction(action, id, btn, load) {
  if (action === 'reconnect') {
    await api.reconnectDevice(id);
  } else if (action === 'connect-transport') {
    await api.connectDeviceTransport(id);
  } else if (action === 'delete') {
    if (!window.confirm('¿Borrar este dispositivo?')) return;
    await api.deleteDevice(id);
  } else if (action === 'favorite') {
    const current = btn.getAttribute('aria-pressed') === 'true';
    await api.setFavorite(id, !current);
  } else {
    return;
  }
  await load();
}

window.addEventListener('DOMContentLoaded', () => {
  const root = document.getElementById('devices');
  if (root) initDevicesView(root);
});
