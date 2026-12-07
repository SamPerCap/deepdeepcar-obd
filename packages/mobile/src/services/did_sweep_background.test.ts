/** SPEC 0071 AC5 — background runner: auto-start, stops, holds, resume, timers (§12). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn() }));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));

import {
  backgroundSweepStateForTests,
  holdBackgroundSweep,
  installBackgroundSweep,
  pauseBackgroundSweep,
  pendingUnits,
  resumeBackgroundSweep,
  type BackgroundSweepDeps
} from '@/services/did_sweep_background';
import type { DidSweepResult } from '@/application/services/did_sweep_service';
import type { SweepProgress } from '@/application/services/did_sweep_plan';
import { useDeviceStore } from '@/store/device_store';
import { useDidSweepStore } from '@/store/did_sweep_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

const DELAY = 10_000;
const session = (): VgateStack => ({}) as VgateStack;

/** Controllable fake sweep: each start stays running until `finish` (or a cancel). */
function fakeDeps(progress: SweepProgress[] = []) {
  const starts: string[][] = [];
  const cancels: string[] = [];
  let resolveRun: ((r: DidSweepResult | null) => void) | null = null;
  let running = false;
  let stopped: Promise<void> = Promise.resolve();
  let markStopped: () => void = () => undefined;
  const end = (r: DidSweepResult | null): void => {
    running = false;
    resolveRun?.(r);
    resolveRun = null;
    markStopped();
  };
  const deps: Partial<BackgroundSweepDeps> = {
    start: (units) => {
      starts.push([...units]);
      running = true;
      stopped = new Promise((r) => (markStopped = r));
      return new Promise((resolve) => (resolveRun = resolve));
    },
    cancel: (reason) => {
      cancels.push(reason);
      if (running) end({ cancelled: true, requests: 1, hits: 0, skippedUnits: [] });
    },
    stopped: () => stopped,
    isRunning: () => running,
    presentUnits: async () => ['7E0', '714', '712'],
    loadProgress: async () => progress,
    isEnabled: async () => true,
    getOrder: async () => ['714', '710'],
    refreshOverview: async () => undefined,
    startDelayMs: DELAY,
    silentRetryMs: 60_000
  };
  return { deps, starts, cancels, end, isRunning: () => running };
}

/** Lets the pending promise chains settle under fake timers. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('SPEC 0071 background sweep', () => {
  let uninstall: () => void = () => undefined;
  beforeEach(() => {
    jest.useFakeTimers();
    useDeviceStore.setState({ activeSession: null, ecuSilent: false });
    useDidSweepStore.setState({ pauseReason: null });
  });
  afterEach(() => {
    uninstall();
    useDeviceStore.setState({ activeSession: null, ecuSilent: false });
    jest.useRealTimers();
  });

  it('starts by itself after the delay once connected, units in order with pending work only', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY - 1);
    await flush();
    expect(f.starts).toHaveLength(0);
    jest.advanceTimersByTime(1);
    await flush();
    expect(f.starts).toEqual([['714', '712', '7E0']]);
  });

  it('nothing pending, setting off, ECU silent or held: no start', async () => {
    const off = fakeDeps();
    uninstall = installBackgroundSweep({ ...off.deps, isEnabled: async () => false });
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(off.starts).toHaveLength(0);
    expect(useDidSweepStore.getState().pauseReason).toBe('disabled');
    uninstall();

    const silent = fakeDeps();
    useDeviceStore.setState({ activeSession: null });
    uninstall = installBackgroundSweep(silent.deps);
    useDeviceStore.setState({ activeSession: session(), ecuSilent: true });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(silent.starts).toHaveLength(0);
    expect(useDidSweepStore.getState().pauseReason).toBe('silent');

    // The ECU answers again: starts after the delay.
    useDeviceStore.setState({ ecuSilent: false });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(silent.starts).toHaveLength(1);
  });

  it('pendingUnits drops finished units', async () => {
    const done: SweepProgress[] = [{ ecu: '712', start: 0x1800, end: 0x18ff, doneUntil: 0x18ff, startedAt: 1, updatedAt: 1 }];
    for (const s of [0xf180, 0x0400, 0x0600]) done.push({ ecu: '712', start: s, end: s === 0xf180 ? 0xf1ff : s | 0xff, doneUntil: s === 0xf180 ? 0xf1ff : s | 0xff, startedAt: 1, updatedAt: 1 });
    const f = fakeDeps(done);
    expect(await pendingUnits(f.deps as BackgroundSweepDeps)).toEqual(['714', '7E0']);
  });

  it('stops on link loss and on ignition off; the next connection resumes', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.isRunning()).toBe(true);
    useDeviceStore.setState({ activeSession: null });
    expect(f.cancels).toContain('link');
    expect(f.isRunning()).toBe(false);
    expect(backgroundSweepStateForTests().timer).toBe(false);

    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.starts).toHaveLength(2);
    useDeviceStore.setState({ ecuSilent: true });
    expect(f.cancels).toContain('ignition');
  });

  it('a silent run (ignition off without a poller) retries after a minute on the same connection', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    f.end({ cancelled: false, requests: 8, hits: 0, skippedUnits: [], silent: true });
    await flush();
    expect(useDidSweepStore.getState().pauseReason).toBe('silent');
    jest.advanceTimersByTime(59_999);
    await flush();
    expect(f.starts).toHaveLength(1);
    jest.advanceTimersByTime(1);
    await flush();
    expect(f.starts).toHaveLength(2);
  });

  it('a silent unit is deferred (others go first); silent again after another answered: it becomes exempt', async () => {
    const f = fakeDeps();
    const opts: Array<{ silentExempt?: ReadonlySet<string> }> = [];
    const start = f.deps.start!;
    uninstall = installBackgroundSweep({ ...f.deps, start: (units, o) => (opts.push(o ?? {}), start(units, o)) });
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    f.end({ cancelled: false, requests: 8, hits: 0, skippedUnits: [], silent: true, silentEcu: '714', answeredUnits: [] });
    await flush();
    jest.advanceTimersByTime(1000);
    await flush();
    expect(f.starts[1]).toEqual(['712', '7E0', '714']);
    expect(backgroundSweepStateForTests().deferred).toEqual(['714']);
    // 712 answers, then the sweep reaches 714 again and it is still silent: a quiet unit.
    f.end({ cancelled: false, requests: 30, hits: 2, skippedUnits: [], silent: true, silentEcu: '714', answeredUnits: ['712'] });
    await flush();
    expect(backgroundSweepStateForTests()).toMatchObject({ deferred: [], exempt: ['714'] });
    jest.advanceTimersByTime(1000);
    await flush();
    expect(f.starts).toHaveLength(3);
    expect([...(opts[2].silentExempt ?? [])]).toEqual(['714']);
    // A new connection forgets both sets.
    useDeviceStore.setState({ activeSession: session() });
    expect(backgroundSweepStateForTests()).toMatchObject({ deferred: [], exempt: [] });
  });

  it('a direct session swap stops the run bound to the old stack', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.isRunning()).toBe(true);
    useDeviceStore.setState({ activeSession: session() });
    expect(f.cancels).toContain('link');
    expect(f.isRunning()).toBe(false);
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.starts).toHaveLength(2);
  });

  it('a hold stops the run, waits for it, blocks starts until released, then restarts after the delay', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    const release = await holdBackgroundSweep('discovery');
    expect(f.cancels).toContain('hold');
    expect(f.isRunning()).toBe(false);
    await resumeBackgroundSweep();
    expect(f.starts).toHaveLength(1);
    release();
    release(); // idempotent
    expect(backgroundSweepStateForTests().holds).toBe(0);
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.starts).toHaveLength(2);
  });

  it('«Pausar» lasts until «Reanudar» or the next connection', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    pauseBackgroundSweep();
    expect(f.isRunning()).toBe(false);
    useDeviceStore.setState({ ecuSilent: true });
    useDeviceStore.setState({ ecuSilent: false });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.starts).toHaveLength(1);
    expect(useDidSweepStore.getState().pauseReason).toBe('user');
    await resumeBackgroundSweep();
    expect(f.starts).toHaveLength(2);
    pauseBackgroundSweep();
    useDeviceStore.setState({ activeSession: null });
    useDeviceStore.setState({ activeSession: session() });
    jest.advanceTimersByTime(DELAY);
    await flush();
    expect(f.starts).toHaveLength(3);
  });

  it('uninstall clears the timer, stops the run and ignores later store changes', async () => {
    const f = fakeDeps();
    uninstall = installBackgroundSweep(f.deps);
    useDeviceStore.setState({ activeSession: session() });
    expect(backgroundSweepStateForTests().timer).toBe(true);
    uninstall();
    uninstall = () => undefined;
    expect(backgroundSweepStateForTests()).toMatchObject({ installed: false, timer: false });
    expect(jest.getTimerCount()).toBe(0);
    useDeviceStore.setState({ activeSession: null });
    useDeviceStore.setState({ activeSession: session() });
    expect(jest.getTimerCount()).toBe(0);
  });
});
