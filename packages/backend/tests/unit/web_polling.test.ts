import { createPoller } from '../../public/js/polling.js';

describe('polling.js createPoller (SPEC 0014, CA2, CA3, CA4)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('does not tick immediately; ticks after each intervalMs', () => {
    const onTick = jest.fn();
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();
    expect(onTick).toHaveBeenCalledTimes(0);

    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('isRunning() reflects start/stop transitions', () => {
    const poller = createPoller({ intervalMs: 1000, onTick: jest.fn() });

    expect(poller.isRunning()).toBe(false);
    poller.start();
    expect(poller.isRunning()).toBe(true);
    poller.stop();
    expect(poller.isRunning()).toBe(false);
  });

  it('CA3: stop() halts ticking — no further ticks after stop', () => {
    const onTick = jest.fn();
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();
    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(1);

    poller.stop();
    jest.advanceTimersByTime(5000);
    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('resumes ticking after stop() then start()', () => {
    const onTick = jest.fn();
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();
    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(1);

    poller.stop();
    jest.advanceTimersByTime(3000);
    expect(onTick).toHaveBeenCalledTimes(1);

    poller.start();
    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('double-start does not leak a second timer', () => {
    const onTick = jest.fn();
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();
    poller.start();
    jest.advanceTimersByTime(1000);

    expect(onTick).toHaveBeenCalledTimes(1);
  });

  it('CA2: setInterval() while running changes cadence without stale double-fire', () => {
    const onTick = jest.fn();
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();
    poller.setInterval(500);

    jest.advanceTimersByTime(500);
    expect(onTick).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(500);
    expect(onTick).toHaveBeenCalledTimes(2);
  });

  it('CA4: a rejecting onTick never crashes the loop and ticking continues', async () => {
    const onTick = jest.fn(() => Promise.reject(new Error('boom')));
    const poller = createPoller({ intervalMs: 1000, onTick });

    poller.start();

    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(1);

    // Let the rejected promise settle (with its .catch(() => {})) without throwing.
    await Promise.resolve();
    await Promise.resolve();

    jest.advanceTimersByTime(1000);
    expect(onTick).toHaveBeenCalledTimes(2);

    await Promise.resolve();
    await Promise.resolve();
  });
});
