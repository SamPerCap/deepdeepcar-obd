const mockLogInfo = jest.fn();
const mockLogWarn = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: (...a: unknown[]) => mockLogInfo(...a),
  logWarn: (...a: unknown[]) => mockLogWarn(...a),
  logError: jest.fn()
}));

import type { ForegroundRunner } from '@/core/interfaces/foreground_runner';
import { TRIP_NOTIFICATION_RECONNECTING, TRIP_NOTIFICATION_TITLE, tripNotificationText } from '@/lib/trip_notification';
import type { TripStatus } from '@/services/trip_logger';
import { NOTIFICATION_EVERY_MS, resetTripForegroundForTests, startTripForeground, type TripForegroundDeps } from './trip_foreground';

interface FakeRunner extends ForegroundRunner {
  readonly start: jest.Mock;
  readonly update: jest.Mock;
  readonly stop: jest.Mock;
  task: (() => Promise<void>) | null;
  running: boolean;
}

function fakeRunner(): FakeRunner {
  const r: FakeRunner = {
    task: null,
    running: false,
    start: jest.fn(async (_o: unknown, task: () => Promise<void>) => {
      r.task = task;
      r.running = true;
    }),
    update: jest.fn(async () => undefined),
    stop: jest.fn(async () => {
      r.running = false;
    }),
    isRunning: () => r.running
  };
  return r;
}

function deferred(): { promise: Promise<void>; resolve: () => void; reject: (e: Error) => void } {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function harness(runner: FakeRunner = fakeRunner()) {
  let clock = 1_000_000;
  let session = true;
  let sessionCb: ((has: boolean) => void) | null = null;
  const unsubscribe = jest.fn(() => {
    sessionCb = null;
  });
  const emit = jest.fn();
  const deps: TripForegroundDeps = {
    runner,
    now: () => clock,
    hasSession: () => session,
    subscribeSession: (cb) => {
      sessionCb = cb;
      return unsubscribe;
    },
    emit
  };
  return {
    runner,
    deps,
    emit,
    unsubscribe,
    advance: (ms: number) => {
      clock += ms;
    },
    now: () => clock,
    setSession: (has: boolean) => {
      session = has;
      sessionCb?.(has);
    }
  };
}

function status(clock: number, samples: number): TripStatus {
  return { active: true, tripId: 1, startedAt: clock, samples, signals: 3, activeSignals: 3, rps: 4, sps: 5, reconnects: 0, endReason: null };
}

beforeEach(() => {
  resetTripForegroundForTests();
  mockLogInfo.mockClear();
  mockLogWarn.mockClear();
});

describe('startTripForeground (SPEC 0078 RF2)', () => {
  it('starts the service once with the title and a task that lasts as long as the trip', async () => {
    const h = harness();
    const trip = deferred();
    const handle = await startTripForeground(trip.promise, h.deps);
    expect(handle).not.toBeNull();
    expect(h.runner.start).toHaveBeenCalledTimes(1);
    expect(h.runner.start.mock.calls[0][0]).toEqual({ title: TRIP_NOTIFICATION_TITLE, text: tripNotificationText(null, true, h.now()) });
    expect(h.emit).toHaveBeenCalledWith('fgs_start', null);

    let taskDone = false;
    void h.runner.task!().then(() => {
      taskDone = true;
    });
    await Promise.resolve();
    expect(taskDone).toBe(false);
    trip.resolve();
    await handle!.closed;
    expect(taskDone).toBe(true);
  });

  it.each(['user', 'idle', 'error'])('stops the service and unsubscribes when the trip ends (%s)', async () => {
    // Every end reason resolves `finished` (the reason lives in the trip file, not the promise).
    const h = harness();
    const trip = deferred();
    const handle = await startTripForeground(trip.promise, h.deps);
    trip.resolve();
    await handle!.closed;
    expect(h.runner.stop).toHaveBeenCalledTimes(1);
    expect(h.unsubscribe).toHaveBeenCalledTimes(1);
    expect(mockLogInfo).toHaveBeenCalledWith('trip_foreground', 'service stopped', { trip: 'finished' });
  });

  it('stops the service when the trip promise rejects, and the task still resolves', async () => {
    const h = harness();
    const trip = deferred();
    const handle = await startTripForeground(trip.promise, h.deps);
    const task = h.runner.task!();
    trip.reject(new Error('boom'));
    await expect(task).resolves.toBeUndefined();
    await handle!.closed;
    expect(h.runner.stop).toHaveBeenCalledTimes(1);
    expect(mockLogInfo).toHaveBeenCalledWith('trip_foreground', 'service stopped', { trip: 'failed' });
  });

  it('a start failure returns null, logs once, records fgs_error and allows a later start', async () => {
    const runner = fakeRunner();
    runner.start.mockRejectedValueOnce(new Error('no service'));
    const h = harness(runner);
    expect(await startTripForeground(deferred().promise, h.deps)).toBeNull();
    expect(mockLogWarn).toHaveBeenCalledTimes(1);
    expect(mockLogWarn.mock.calls[0][1]).toBe('service unavailable');
    expect(h.emit).toHaveBeenCalledWith('fgs_error', { error: 'no service' });
    expect(await startTripForeground(deferred().promise, h.deps)).not.toBeNull();
  });

  it('ignores a second start while one is running, and allows it after the first closed', async () => {
    const h = harness();
    const first = deferred();
    const handle = await startTripForeground(first.promise, h.deps);
    expect(await startTripForeground(deferred().promise, h.deps)).toBeNull();
    expect(h.runner.start).toHaveBeenCalledTimes(1);
    first.resolve();
    await handle!.closed;
    expect(await startTripForeground(deferred().promise, h.deps)).not.toBeNull();
    expect(h.runner.start).toHaveBeenCalledTimes(2);
  });

  it('a stop failure is logged and does not block the next trip', async () => {
    const runner = fakeRunner();
    runner.stop.mockRejectedValueOnce(new Error('stop failed'));
    const h = harness(runner);
    const trip = deferred();
    const handle = await startTripForeground(trip.promise, h.deps);
    trip.resolve();
    await handle!.closed;
    expect(mockLogWarn.mock.calls.map((c) => c[1])).toContain('service stop failed');
    expect(await startTripForeground(deferred().promise, h.deps)).not.toBeNull();
  });
});

describe('notification updates (SPEC 0078 RF3)', () => {
  it('updates on the first status, then at most every NOTIFICATION_EVERY_MS', async () => {
    const h = harness();
    const handle = (await startTripForeground(deferred().promise, h.deps))!;
    const start = h.now();
    handle.onStatus(status(start, 10));
    expect(h.runner.update).toHaveBeenCalledTimes(1);
    expect(h.runner.update).toHaveBeenLastCalledWith(tripNotificationText(status(start, 10), true, h.now()));

    h.advance(NOTIFICATION_EVERY_MS - 1);
    handle.onStatus(status(start, 20));
    expect(h.runner.update).toHaveBeenCalledTimes(1);

    h.advance(1);
    handle.onStatus(status(start, 30));
    expect(h.runner.update).toHaveBeenCalledTimes(2);
    expect(h.runner.update).toHaveBeenLastCalledWith(tripNotificationText(status(start, 30), true, h.now()));
  });

  it('updates immediately when the session is lost and when it comes back', async () => {
    const h = harness();
    const handle = (await startTripForeground(deferred().promise, h.deps))!;
    const start = h.now();
    handle.onStatus(status(start, 10));
    h.advance(1000);
    h.setSession(false);
    expect(h.runner.update).toHaveBeenCalledTimes(2);
    expect(h.runner.update).toHaveBeenLastCalledWith(TRIP_NOTIFICATION_RECONNECTING);
    h.advance(1000);
    h.setSession(true);
    expect(h.runner.update).toHaveBeenCalledTimes(3);
    expect(h.runner.update).toHaveBeenLastCalledWith(tripNotificationText(status(start, 10), true, h.now()));
  });

  it('a failing update is logged, not thrown', async () => {
    const runner = fakeRunner();
    runner.update.mockRejectedValueOnce(new Error('no notif'));
    const h = harness(runner);
    const handle = (await startTripForeground(deferred().promise, h.deps))!;
    expect(() => handle.onStatus(status(h.now(), 1))).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(mockLogWarn.mock.calls.map((c) => c[1])).toContain('notification update failed');
  });

  it('no update after the trip ended', async () => {
    const h = harness();
    const trip = deferred();
    const handle = (await startTripForeground(trip.promise, h.deps))!;
    trip.resolve();
    await handle.closed;
    h.advance(NOTIFICATION_EVERY_MS);
    handle.onStatus(status(h.now(), 99));
    expect(h.runner.update).not.toHaveBeenCalled();
  });
});
