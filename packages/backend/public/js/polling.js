/**
 * Generic start/stop polling loop over setInterval. Single timer, no leaks.
 * Fire-and-forget onTick; a rejecting onTick never crashes the loop.
 */

/**
 * @typedef {Object} PollerOptions
 * @property {number} intervalMs        - tick period in ms (>0).
 * @property {() => (void|Promise<void>)} onTick - invoked each interval.
 */

/**
 * @typedef {Object} Poller
 * @property {() => void} start           - begin ticking (no-op if already running).
 * @property {() => void} stop            - halt; clears the timer, no further ticks.
 * @property {(ms: number) => void} setInterval - change cadence; if running, restart timer with new period.
 * @property {() => boolean} isRunning
 */

/**
 * Create a start/stop polling loop over setInterval. Single timer; no leaks.
 * @param {PollerOptions} options
 * @returns {Poller}
 */
export function createPoller(options) {
  let intervalMs = options.intervalMs;
  const onTick = options.onTick;
  /** @type {ReturnType<typeof setInterval>|null} */
  let timer = null;

  /** Invoke onTick fire-and-forget; swallow async rejections so the loop survives. */
  function tick() {
    const result = onTick();
    if (result && typeof result.then === 'function') {
      result.catch(() => {});
    }
  }

  function start() {
    if (timer !== null) return;
    timer = setInterval(tick, intervalMs);
  }

  function stop() {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  }

  /**
   * @param {number} ms
   */
  function setInterval_(ms) {
    intervalMs = ms;
    if (timer !== null) {
      clearInterval(timer);
      timer = setInterval(tick, intervalMs);
    }
  }

  function isRunning() {
    return timer !== null;
  }

  return { start, stop, setInterval: setInterval_, isRunning };
}
