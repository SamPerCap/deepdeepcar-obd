/**
 * Sliding-window realtime chart backed by an injectable uPlot ctor.
 * The ctor is injectable so tests never touch real uPlot/canvas/GL.
 */

/**
 * Minimal uPlot ctor surface used by the wrapper (for typing/mocking).
 * @typedef {Object} UPlotInstance
 * @property {(data: [number[], number[]]) => void} setData
 * @property {() => void} destroy
 */

/**
 * @callback UPlotCtor
 * @param {object} opts
 * @param {[number[], number[]]} data
 * @param {HTMLElement} mountEl
 * @returns {UPlotInstance}
 */

/**
 * @typedef {Object} ChartOptions
 * @property {number} [maxPoints=120]   - sliding-window size N (>0).
 * @property {[number, number]} [range] - normal band [min, max] for visual band (optional).
 * @property {string} [label]           - series label.
 * @property {number} [width=400]       - uPlot canvas width in px (default 400).
 * @property {number} [height=120]      - uPlot canvas height in px (default 120).
 */

/**
 * @typedef {Object} Chart
 * @property {(ts: number, value: number) => void} push - append point; drop oldest beyond N.
 * @property {() => void} reset    - clear all points (empty window); pushes empty data to uPlot.
 * @property {() => void} destroy  - destroy underlying uPlot instance and drop references.
 * @property {() => number} size   - current number of points in the window (for tests).
 */

/**
 * Create a sliding-window realtime chart backed by an injected uPlot ctor.
 * @param {HTMLElement} mountEl
 * @param {ChartOptions} [opts]
 * @param {{ uPlotCtor?: UPlotCtor }} [deps]
 * @returns {Chart}
 */
export function createChart(mountEl, opts = {}, deps = {}) {
  const maxPoints = opts.maxPoints === undefined ? 120 : opts.maxPoints;
  const uPlotCtor = deps.uPlotCtor || globalThis.uPlot;

  /** @type {number[]} */
  let xs = [];
  /** @type {number[]} */
  let ys = [];

  const uOpts = {
    width: opts.width === undefined ? 400 : opts.width,
    height: opts.height === undefined ? 120 : opts.height,
    series: [{}, { label: opts.label }],
  };
  /** @type {UPlotInstance|null} */
  let instance = uPlotCtor ? uPlotCtor(uOpts, [xs, ys], mountEl) : null;

  /**
   * @param {number} ts
   * @param {number} value
   */
  function push(ts, value) {
    xs.push(ts);
    ys.push(value);
    while (xs.length > maxPoints) {
      xs.shift();
      ys.shift();
    }
    if (instance) instance.setData([xs, ys]);
  }

  function reset() {
    xs.length = 0;
    ys.length = 0;
    if (instance) instance.setData([[], []]);
  }

  function destroy() {
    if (instance) {
      instance.destroy();
      instance = null;
    }
    xs = [];
    ys = [];
  }

  function size() {
    return xs.length;
  }

  return { push, reset, destroy, size };
}
