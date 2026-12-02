/**
 * Presentation metadata for the 3 real DIDs + pinned-widget persistence.
 * Pure library (no window listeners). Domain fields (name/unit/kind) are NOT
 * duplicated here — they are read from sensor_catalog.js (single source).
 */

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
 * @property {number} [limit]                 - absent on the last (catch-all).
 * @property {'ok'|'warn'|'danger'} state
 * @property {string} text
 */
/**
 * DisplayMeta + merged domain fields (what render/grid consume).
 * @typedef {DisplayMeta & { did:string, name:string, unit:string,
 *   kind:'LINEAR'|'BITFIELD' }} ResolvedMeta
 */

/**
 * Presentation metadata per real DID (the 3 DIDs of sensor_catalog.js).
 * Gauge thresholds are PRESENTATION DEFAULTS (not normative domain limits).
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
/** Event on `document` the advanced view dispatches after savePinned; home.js listens. */
export const PINNED_CHANGED_EVENT = 'telemetry:pinnedchanged';
/** Default = the 3 real DIDs, in catalog order. */
export const DEFAULT_PINNED = Object.freeze(['IDE00193', 'IDE00201', 'IDE00202']);

/**
 * DisplayMeta merged with the domain fields (name/unit/kind) of sensor_catalog.
 * @param {string} did
 * @returns {ResolvedMeta|undefined} undefined if the DID is in neither source.
 */
export function getDisplayMeta(did) {
  const meta = DISPLAY_META[did];
  const entry = getSensor(did);
  if (!meta || !entry) return undefined;
  return { did, name: entry.name, unit: entry.unit, kind: entry.kind, ...meta };
}

/**
 * Persisted pinned DIDs. Empty/unreadable localStorage → DEFAULT_PINNED. Filters
 * DIDs no longer in DISPLAY_META; if empty after filtering → DEFAULT_PINNED.
 * Caps to MAX_WIDGETS. Never throws. (CA1)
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
 * Persist the pinned-DIDs array as JSON. Never throws (try/catch). (CA5)
 * @param {string[]} pinned
 * @returns {void}
 */
export function savePinned(pinned) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned)); } catch (_) { /* no-op */ }
}
