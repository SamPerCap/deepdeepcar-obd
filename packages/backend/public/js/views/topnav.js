/**
 * Topnav view: pure connection-state helpers (unit-tested, DOM-in/DOM-out) +
 * IO wiring (initTopnav — profile dropdown + a MutationObserver mirroring
 * #connection-status onto the visible conn-pill/hero badge). Manual-verify.
 * No domain logic, no globals in the pure functions, none of them throw on null.
 */

/** Etiquetas del pill por estado. */
export const CONN_PILL_LABELS = Object.freeze({
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});

/** Etiquetas del badge del hero por estado. */
export const HERO_BADGE_LABELS = Object.freeze({
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});

/**
 * @typedef {'connected'|'connecting'|'disconnected'} ConnState
 */

/**
 * Deriva el estado visual del pill leyendo la clase de #connection-status.
 * Solo produce 'connected' | 'disconnected' (el estado 'connecting' es transitorio
 * y lo aplica imperativamente la quick-action, no esta fuente). Nunca lanza.
 * @param {Element|null} statusEl
 * @returns {'connected'|'disconnected'}
 */
export function connPillStateFromStatus(statusEl) {
  if (statusEl && statusEl.classList && statusEl.classList.contains('status--connected')) {
    return 'connected';
  }
  return 'disconnected';
}

/**
 * Aplica un estado al pill: pill.dataset.state + textContent de .conn-label. Nunca lanza.
 * @param {Element|null} pill
 * @param {ConnState} state
 * @returns {void}
 */
export function applyConnPillState(pill, state) {
  if (!pill) return;
  pill.dataset.state = state;
  const label = pill.querySelector('.conn-label');
  if (label) label.textContent = CONN_PILL_LABELS[state] ?? '';
}

/**
 * Aplica un estado al badge del hero: badge.dataset.state + textContent de
 * .hero-badge-label (preserva el .pulse-dot hijo). Nunca lanza.
 * @param {Element|null} badge
 * @param {ConnState} state
 * @returns {void}
 */
export function applyHeroBadge(badge, state) {
  if (!badge) return;
  badge.dataset.state = state;
  const label = badge.querySelector('.hero-badge-label');
  if (label) label.textContent = HERO_BADGE_LABELS[state] ?? '';
}

/**
 * Sincroniza toda la UI de conexión (pill + hero badge) desde #connection-status.
 * Busca #conn-pill y #hero-badge bajo `root`. Pura respecto a IO. Nunca lanza.
 * (Este es el objetivo de la prueba jsdom de CA2.)
 * @param {Element|null} statusEl
 * @param {Document|HTMLElement} [root=document]
 * @returns {void}
 */
export function syncConnUi(statusEl, root) {
  const scope = root || (typeof document !== 'undefined' ? document : null);
  if (!scope || typeof scope.querySelector !== 'function') return;
  const state = connPillStateFromStatus(statusEl);
  applyConnPillState(scope.querySelector('#conn-pill'), state);
  applyHeroBadge(scope.querySelector('#hero-badge'), state);
}

/**
 * Cablea el dropdown de perfil: toggle de '.open' + aria-expanded y cierre por
 * click fuera. IO/side-effecting.
 * @param {Document} doc
 * @returns {void}
 */
function wireProfileDropdown(doc) {
  const trigger = doc.getElementById('profile-trigger');
  const dropdown = doc.getElementById('profile-dropdown');
  if (!trigger || !dropdown) return;
  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = dropdown.classList.toggle('open');
    trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  doc.addEventListener('click', () => {
    dropdown.classList.remove('open');
    trigger.setAttribute('aria-expanded', 'false');
  });
}

/**
 * Observa la clase de #connection-status y refleja cada cambio en el pill/badge.
 * Hace un sync inicial. IO/side-effecting.
 * @param {Document} doc
 * @returns {void}
 */
function wireConnObserver(doc) {
  const statusEl = doc.getElementById('connection-status');
  syncConnUi(statusEl, doc);
  if (!statusEl || typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(() => syncConnUi(statusEl, doc));
  observer.observe(statusEl, { attributes: true, attributeFilter: ['class'] });
}

/**
 * Cablea el topnav: dropdown de perfil (toggle/aria/cierre por click-fuera) y
 * un MutationObserver sobre #connection-status que llama syncConnUi en cada
 * cambio de clase. Hace un sync inicial. IO/side-effecting.
 * @param {Document} [doc=document]
 * @returns {void}
 */
export function initTopnav(doc) {
  const d = doc || document;
  wireProfileDropdown(d);
  wireConnObserver(d);
}

window.addEventListener('DOMContentLoaded', () => initTopnav(document));
