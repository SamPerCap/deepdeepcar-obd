import { pingHealth } from './health.js';

/** Health poll cadence in milliseconds. */
const POLL_INTERVAL_MS = 5000;

/** Known section ids; unknown hashes fall back to 'home'. */
const SECTIONS = ['home', 'devices', 'dashboard', 'telemetry-advanced', 'ajustes'];

/** @type {import('./views/vehicle_3d.js').Vehicle3dHandle|null} */
let vehicle3dHandle = null;

/** Guards the async mount window against re-entrant double-mounts. */
let vehicle3dMounting = false;

/** @type {import('./views/telemetry_advanced.js').TelemetryAdvancedHandle|null} */
let telemetryAdvHandle = null;

/** Guards the async import/mount window against re-entrant double-mounts. */
let telemetryAdvMounting = false;

/** @type {import('./views/settings.js').SettingsHandle|null} */
let settingsHandle = null;

/** Guards the async import/mount window against re-entrant double-mounts. */
let settingsMounting = false;

/**
 * Show or hide the 0015 static fallback inside the slot.
 * @param {HTMLElement} slot
 * @param {boolean} hidden
 * @returns {void}
 */
function setFallbackHidden(slot, hidden) {
  const fallback = slot.querySelector('.vehicle-3d-slot__fallback');
  if (fallback) fallback.hidden = hidden;
}

/**
 * Lazy-mount the 3D viewer when Home is active; dispose when leaving.
 * Fallback (0015 static placeholder) stays visible unless WebGL is available
 * AND mount succeeds (RF4). Never lets an exception escape or blank the Home.
 * @param {string} activeId - the section id that just became active.
 * @returns {Promise<void>}
 */
async function syncVehicle3d(activeId) {
  if (activeId !== 'home') {
    vehicle3dHandle?.dispose();
    vehicle3dHandle = null;
    return;
  }
  if (vehicle3dHandle || vehicle3dMounting) return;
  const slot = document.getElementById('vehicle-3d-slot');
  if (!slot) return;
  vehicle3dMounting = true;
  try {
    const { isWebGLAvailable } = await import('./webgl_support.js');
    if (!isWebGLAvailable()) return;
    const { mountVehicle3d } = await import('./views/vehicle_3d_bootstrap.js');
    const handle = await mountVehicle3d(slot);
    setFallbackHidden(slot, true);
    vehicle3dHandle = handle;
  } catch {
    setFallbackHidden(slot, false);
    slot.querySelector('canvas')?.remove();
    vehicle3dHandle = null;
  } finally {
    vehicle3dMounting = false;
  }
}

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

/**
 * Show the section matching `id`, hide the rest, and mark the active nav link.
 * @param {string} id - Target section id.
 * @returns {void}
 */
function showSection(id) {
  for (const section of document.querySelectorAll('.view')) {
    section.hidden = section.id !== id;
  }
  for (const link of document.querySelectorAll('.app-nav a')) {
    const active = link.getAttribute('data-nav') === id;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

/**
 * Resolve the current section from the URL hash, defaulting to 'home'.
 * @returns {string} A valid section id.
 */
function currentSection() {
  const id = location.hash.slice(1) || 'home';
  return SECTIONS.includes(id) ? id : 'home';
}

/**
 * Poll backend health and reflect it on the #connection-status indicator.
 * @returns {Promise<void>}
 */
async function refreshHealth() {
  const state = await pingHealth();
  const el = document.getElementById('connection-status');
  if (!el) return;
  const connected = state === 'connected';
  el.textContent = connected ? 'Conectado' : 'Desconectado';
  el.classList.toggle('status--connected', connected);
  el.classList.toggle('status--disconnected', !connected);
}

window.addEventListener('hashchange', () => {
  const active = currentSection();
  showSection(active);
  syncVehicle3d(active);
  syncTelemetryAdvanced(active);
  syncSettings(active);
});

// Initial mount is driven by home.js's 'home:rendered' event (dispatched after
// the #vehicle-3d-slot is built), not by DOMContentLoaded — the latter races
// home.js's slot creation and would find no slot on first load.
document.addEventListener('home:rendered', () => syncVehicle3d(currentSection()));

window.addEventListener('DOMContentLoaded', () => {
  showSection(currentSection());
  syncTelemetryAdvanced(currentSection());
  syncSettings(currentSection());
  refreshHealth();
  setInterval(refreshHealth, POLL_INTERVAL_MS);
});
