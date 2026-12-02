/**
 * Pure SVG circular gauge: value→angle/color COMPUTE separated from RENDER (CA3).
 * The compute functions are DOM-free and unit-testable; renderGauge builds the DOM.
 * Pure library — no window listeners. Data is always applied via textContent.
 */

export const GAUGE_RADIUS = 82;
export const GAUGE_CIRC = 2 * Math.PI * GAUGE_RADIUS; // ≈ 515.2212

/** Arc stroke per state (ok uses --accent, not --success — design parity). */
export const GAUGE_STROKE = Object.freeze({
  ok: 'var(--accent)', warn: 'var(--warn)', danger: 'var(--danger)',
});
/** Status-text color per state. */
export const GAUGE_STATUS_COLOR = Object.freeze({
  ok: 'var(--success)', warn: 'var(--warn)', danger: 'var(--danger)',
});

/** Static SVG markup (track + fill circles); data is set later via style/textContent. */
const GAUGE_SVG =
  '<svg viewBox="0 0 200 200" class="gauge" aria-hidden="true">' +
    '<circle cx="100" cy="100" r="82" class="gauge-track"/>' +
    '<circle cx="100" cy="100" r="82" class="gauge-fill"/>' +
  '</svg>';

/**
 * Clamp v to [0,1].
 * @param {number} v
 * @returns {number}
 */
export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

/**
 * stroke-dashoffset proportional to the value: GAUGE_CIRC * (1 - clamp01(value/max)).
 * value/max=0 → offset=GAUGE_CIRC (empty arc); =1 → offset=0 (full arc). (CA3)
 * @param {number} value
 * @param {number} max
 * @param {number} [circ=GAUGE_CIRC]
 * @returns {number} never NaN if max>0; if max<=0 returns circ (empty arc).
 */
export function gaugeDashoffset(value, max, circ = GAUGE_CIRC) {
  if (!(max > 0)) return circ;
  return circ * (1 - clamp01(value / max));
}

/**
 * First threshold whose `limit` is >= value (value <= limit), or the final
 * catch-all (no `limit`). The array MUST be in ascending order of `limit`. (CA3)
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
 * Format the gauge number: decimals=0 → rounded es-ES locale; else → toFixed.
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number} value
 * @returns {string}
 */
export function formatGaugeValue(meta, value) {
  return meta.decimals === 0
    ? Math.round(value).toLocaleString('es-ES')
    : value.toFixed(meta.decimals);
}

/**
 * Create a <span class="{cls}"> with text via textContent.
 * @param {string} cls
 * @param {string} text
 * @returns {HTMLSpanElement}
 */
function spanEl(cls, text) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/**
 * Build the static SVG element from the template.
 * @returns {Element}
 */
function gaugeSvg() {
  const tpl = document.createElement('template');
  tpl.innerHTML = GAUGE_SVG;
  return /** @type {Element} */ (tpl.content.firstElementChild);
}

/**
 * Apply dasharray (=GAUGE_CIRC) + dashoffset + stroke INLINE, independent of CSS.
 * @param {HTMLElement} fill
 * @param {number|null} value
 * @param {number|null} max
 * @param {import('./sensor_display_catalog.js').GaugeThreshold|null} state
 * @returns {void}
 */
function applyGaugeFill(fill, value, max, state) {
  fill.style.strokeDasharray = String(GAUGE_CIRC);
  fill.style.strokeDashoffset = String(value == null ? GAUGE_CIRC : gaugeDashoffset(value, max || 0));
  if (state) fill.style.stroke = GAUGE_STROKE[state.state];
}

/**
 * Build the .gauge-center block: value + unit + status (data via textContent).
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @param {import('./sensor_display_catalog.js').GaugeThreshold|null} state
 * @returns {HTMLElement}
 */
function gaugeCenter(meta, value, state) {
  const center = document.createElement('div');
  center.className = 'gauge-center';
  const val = spanEl('gauge-value mono', value == null ? '—' : formatGaugeValue(meta, value));
  const status = spanEl('gauge-status', state ? state.text : '—');
  if (state) status.style.color = GAUGE_STATUS_COLOR[state.state];
  center.append(val, spanEl('gauge-unit', meta.unit.toUpperCase()), status);
  return center;
}

/**
 * Render the gauge SVG. value=null → no-data state (empty arc, value "—", status
 * "—" uncolored). With a numeric value: dashoffset+stroke+status per gaugeState.
 * Static SVG via template innerHTML; DATA (value, status) always via textContent. (CA3)
 * @param {import('./sensor_display_catalog.js').ResolvedMeta} meta
 * @param {number|null} value
 * @returns {HTMLElement} <div class="gauge-wrap small"> … </div>
 */
export function renderGauge(meta, value) {
  const wrap = document.createElement('div');
  wrap.className = 'gauge-wrap small';
  wrap.appendChild(gaugeSvg());
  const state = value != null && meta.thresholds ? gaugeState(meta.thresholds, value) : null;
  applyGaugeFill(/** @type {HTMLElement} */ (wrap.querySelector('.gauge-fill')), value, meta.max, state);
  wrap.appendChild(gaugeCenter(meta, value, state));
  return wrap;
}
