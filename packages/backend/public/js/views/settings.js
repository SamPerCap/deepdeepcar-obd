/**
 * Settings/discovery view: real PID/DID discovery against the ECU (replaces the
 * `ajustes.html` design's Math.random()/setTimeout simulation entirely). Pure
 * render (name/unit/id resolution, results table, progress, log line, copy) +
 * the IO wiring `mountSettings` (poller start/stop, mount/dispose, SPEC 0020
 * pattern). NO window auto-init listener — app.js lazy-imports and mounts it.
 * Zero new engine: reuses createPoller() (0014) and api_client's ApiError.
 */

import * as api from '../api_client.js';
import { getSensor } from '../sensor_catalog.js';
import { createPoller } from '../polling.js';

/**
 * @typedef {import('../api_client.js').DiscoveredCodeDTO} DiscoveredCodeDTO
 * @typedef {import('../api_client.js').DiscoveryReportDTO} DiscoveryReportDTO
 * @typedef {import('../api_client.js').DiscoveryStatusDTO} DiscoveryStatusDTO
 */

/** Etiquetas EXACTAS del badge de estado (RF7). Oráculo de Tests. */
export const STATUS_LABELS = Object.freeze({
  SUPPORTED: 'Soportado',
  NOT_SUPPORTED: 'No soportado',
  LOCKED: 'Bloqueado',
  NEGATIVE: 'Negativo',
  INCONCLUSIVE: 'Inconcluso',
});

/** Texto EXACTO cuando el código no tiene nombre real en el catálogo (RF7). */
export const UNKNOWN_CODE_NAME = 'Específico del fabricante';
/** Unidad EXACTA cuando no hay nombre real (RF7). */
export const UNKNOWN_CODE_UNIT = '—';

/**
 * Mapa hex(DID)→DID textual del catálogo. ESPEJO de did_codec.ts:defaultDidMap().
 * DRIFT RISK: mantenido a mano; si cambia el codec del backend, actualizar aquí.
 * IDE00202 no tiene DID numérico (bitfield, no se escanea por rango).
 */
const DID_HEX_TO_CATALOG = Object.freeze({ '0093': 'IDE00193', '0001': 'IDE00201' });

/**
 * Create an element with an optional class and text. Copied from
 * telemetry_advanced.js (SPEC 0020) — same shared micro-pattern, no import to
 * avoid coupling two unrelated views.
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
 * Catalog entry for a discovered code, if its DID is one of the 2 mapped ones.
 * @param {DiscoveredCodeDTO} code
 * @returns {import('../sensor_catalog.js').CatalogEntry|undefined}
 */
function resolveCatalogEntry(code) {
  const catId = code.kind === 'DID' ? DID_HEX_TO_CATALOG[code.id] : undefined;
  return catId ? getSensor(catId) : undefined;
}

/**
 * Nombre a mostrar de un código descubierto. DID mapeado en el catálogo → su
 * nombre real; en otro caso UNKNOWN_CODE_NAME. (RF7)
 * @param {DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeName(code) {
  const entry = resolveCatalogEntry(code);
  return entry ? entry.name : UNKNOWN_CODE_NAME;
}

/**
 * Unidad a mostrar; '—' si el código no tiene nombre real. (RF7)
 * @param {DiscoveredCodeDTO} code
 * @returns {string}
 */
export function codeUnit(code) {
  const entry = resolveCatalogEntry(code);
  return entry ? entry.unit : UNKNOWN_CODE_UNIT;
}

/**
 * Etiqueta del código: PID → 'XXh'; DID → hex tal cual. (RF7)
 * @param {DiscoveredCodeDTO} code
 * @returns {string}
 */
export function formatCodeId(code) {
  return code.kind === 'PID' ? `${code.id}h` : code.id;
}

/**
 * Una fila <tr> de la tabla de resultados: código · nombre · unidad · badge de estado.
 * @param {DiscoveredCodeDTO} code
 * @returns {HTMLTableRowElement}
 */
export function renderResultRow(code) {
  const tr = /** @type {HTMLTableRowElement} */ (el('tr', 'pid-row'));
  tr.dataset.kind = code.kind;
  tr.dataset.id = code.id;
  tr.append(
    el('td', 'pid-code', formatCodeId(code)),
    el('td', 'pid-name', codeName(code)),
    el('td', 'pid-unit', codeUnit(code)),
  );
  const st = el('td', 'pid-status');
  const badge = el('span', `pid-badge status-${code.status.toLowerCase().replace(/_/g, '-')}`,
    STATUS_LABELS[code.status] ?? code.status);
  st.appendChild(badge);
  tr.appendChild(st);
  return tr;
}

/**
 * Cuerpo de la tabla: una fila por código en orden del array. Sin filtrado (RF7:
 * "poblada desde report.codes"). Devuelve un <tbody> nuevo con id de contrato.
 * @param {ReadonlyArray<DiscoveredCodeDTO>} codes
 * @returns {HTMLTableSectionElement}
 */
export function renderResultsBody(codes) {
  const body = /** @type {HTMLTableSectionElement} */ (document.createElement('tbody'));
  body.id = 'discovery-results-body';
  for (const code of codes) body.appendChild(renderResultRow(code));
  return body;
}

/**
 * Porcentaje de progreso (0–100). total<=0 → 0. Clamp a 100. (RF5)
 * @param {number} scanned
 * @param {number} total
 * @returns {number}
 */
export function progressPercent(scanned, total) {
  if (!(total > 0)) return 0;
  return Math.min(100, (scanned / total) * 100);
}

/**
 * Línea de log agregada de un snapshot (RF6, NO trama a trama).
 * running → 'Escaneados N/T · F encontrados'; terminado → '✓ ...'; error → '✗ ...'.
 * @param {DiscoveryStatusDTO} snap
 * @returns {string}
 */
export function statusLogLine(snap) {
  if (snap.error) return `✗ Error: ${snap.error}`;
  if (!snap.running && snap.report) {
    return `✓ Descubrimiento completo — ${snap.found} soportados de ${snap.total || snap.report.stats.scanned} códigos`;
  }
  return `Escaneados ${snap.scanned}/${snap.total} · ${snap.found} encontrados`;
}

/**
 * Copia report.codes (JSON indentado) al portapapeles vía navigator.clipboard.
 * No-op seguro si el portapapeles no está disponible. (RF8/CA6)
 * @param {DiscoveryReportDTO} report
 * @returns {Promise<void>}
 */
export function copyReport(report) {
  const json = JSON.stringify(report.codes, null, 2);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(json);
  }
  return Promise.resolve();
}

/**
 * @typedef {Object} SettingsHandle
 * @property {() => void} dispose - detiene el poller, quita listeners, limpia. Idempotente.
 */

/**
 * Append a log line to the log panel and scroll it into view.
 * @param {HTMLElement} logEl
 * @param {string} text
 * @returns {void}
 */
function appendLogLine(logEl, text) {
  logEl.appendChild(el('p', 'discovery-log-line', text));
  logEl.scrollTop = logEl.scrollHeight;
}

/**
 * Monta la vista de ajustes/descubrimiento en `root` (#ajustes): botón iniciar +
 * copiar + barra de progreso + log agregado + tabla de resultados en vivo. IO.
 * Deps inyectables para test headless.
 * @param {HTMLElement} root
 * @param {{ startDiscovery?: typeof api.startDiscovery,
 *          getDiscoveryStatus?: typeof api.getDiscoveryStatus,
 *          intervalMs?: number }} [deps]
 * @returns {SettingsHandle}
 */
export function mountSettings(root, deps = {}) {
  const start = deps.startDiscovery || api.startDiscovery;
  const getStatus = deps.getDiscoveryStatus || api.getDiscoveryStatus;

  const startBtn = /** @type {HTMLButtonElement} */ (root.querySelector('#discovery-start'));
  const copyBtn = /** @type {HTMLButtonElement} */ (root.querySelector('#discovery-copy'));
  const progressEl = /** @type {HTMLElement} */ (root.querySelector('#discovery-progress'));
  const fillEl = /** @type {HTMLElement} */ (root.querySelector('#discovery-progress-fill'));
  const labelEl = /** @type {HTMLElement} */ (root.querySelector('#discovery-progress-label'));
  const logEl = /** @type {HTMLElement} */ (root.querySelector('#discovery-log'));
  let resultsBody = /** @type {HTMLTableSectionElement} */ (root.querySelector('#discovery-results-body'));

  /** @type {DiscoveryReportDTO|null} */
  let lastReport = null;
  let disposed = false;

  /**
   * @param {DiscoveryStatusDTO} snap
   * @returns {void}
   */
  const applySnapshot = (snap) => {
    progressEl.hidden = false;
    fillEl.style.width = `${progressPercent(snap.scanned, snap.total)}%`;
    labelEl.textContent = `${snap.scanned} / ${snap.total}`;

    appendLogLine(logEl, statusLogLine(snap));

    if (snap.report) {
      lastReport = snap.report;
      const newBody = renderResultsBody(snap.report.codes);
      resultsBody.replaceWith(newBody);
      resultsBody = newBody;
      copyBtn.hidden = false;
    }

    if (snap.running === false) {
      poller.stop();
      startBtn.disabled = false;
      startBtn.textContent = 'Volver a escanear';
    }
  };

  const onTick = async () => {
    try {
      applySnapshot(await getStatus());
    } catch {
      /* swallow — the loop survives (createPoller pattern). */
    }
  };
  const poller = createPoller({ intervalMs: deps.intervalMs ?? 1000, onTick });

  const onStartClick = async () => {
    startBtn.disabled = true;
    startBtn.textContent = 'Escaneando…';
    copyBtn.hidden = true;
    logEl.replaceChildren();
    const freshBody = renderResultsBody([]);
    resultsBody.replaceWith(freshBody);
    resultsBody = freshBody;
    progressEl.hidden = false;
    try {
      await start();
    } catch (e) {
      if (!(e && e.status === 409)) {
        startBtn.disabled = false;
        startBtn.textContent = 'Iniciar descubrimiento';
        appendLogLine(logEl, `✗ Error: ${(e && e.message) || 'fallo al iniciar'}`);
        return;
      }
      // 409 = ya corre uno → seguimos sondeando igualmente (§4 del contrato).
    }
    poller.start();
  };

  const onCopyClick = () => {
    if (lastReport) copyReport(lastReport);
  };

  startBtn.addEventListener('click', onStartClick);
  copyBtn.addEventListener('click', onCopyClick);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    poller.stop();
    startBtn.removeEventListener('click', onStartClick);
    copyBtn.removeEventListener('click', onCopyClick);
    logEl.replaceChildren();
    resultsBody.replaceChildren();
  };

  return { dispose };
}
