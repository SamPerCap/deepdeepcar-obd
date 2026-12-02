/**
 * Shared On/Off indicator. Byte-identical output to the previous inline
 * .sensor-bitfield block of dashboard.js:renderSensorCard (its contract is
 * asserted by web_dashboard_viewmodel.test.ts). Consumed by BOTH dashboard.js
 * and the Home telemetry widget — extracted, not duplicated (§0.1, CA7).
 * Pure library — no window listeners. Data via textContent.
 */

/**
 * On/Off indicator element.
 * @param {boolean} on
 * @returns {HTMLElement} <div class="sensor-bitfield sensor-bitfield--{on|off}"
 *   data-on="{true|false}">{ON|OFF}</div>
 */
export function renderBooleanIndicator(on) {
  const state = on ? 'on' : 'off';
  const bf = document.createElement('div');
  bf.className = `sensor-bitfield sensor-bitfield--${state}`;
  bf.textContent = on ? 'ON' : 'OFF';
  bf.dataset.on = String(on);
  return bf;
}
