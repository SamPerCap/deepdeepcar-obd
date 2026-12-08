import type { ForegroundRunner } from '@/core/interfaces/foreground_runner';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { TRIP_NOTIFICATION_TITLE, tripNotificationText } from '@/lib/trip_notification';
import type { TripStatus } from '@/services/trip_logger';

/**
 * SPEC 0078 — the Android foreground service lives exactly as long as a trip. React Native stops
 * every JS timer when the activity pauses unless a Headless JS task is active
 * (`JavaTimerManager.onHostPause`), so without it the trip logger's sleeps freeze with the screen
 * off or another app in front, and Android later kills the idle process (car bundle 2026-12-08).
 * The service's headless task is the trip's `finished` promise; a failure to start it never
 * blocks the trip (it keeps logging in the foreground as before).
 */
export const NOTIFICATION_EVERY_MS = 15_000;

export interface TripForegroundDeps {
  readonly runner: ForegroundRunner;
  now(): number;
  hasSession(): boolean;
  /** Calls back on every session lost / regained; returns the unsubscribe. */
  subscribeSession(onChange: (hasSession: boolean) => void): () => void;
  /** Trip event sink (the running logger's); absent = no trip events. */
  emit?(type: string, info: Record<string, unknown> | null): void;
}

export interface TripForegroundHandle {
  /** Feed of the logger's status; the notification text is refreshed at most every NOTIFICATION_EVERY_MS. */
  onStatus(status: TripStatus): void;
  /** Resolves once the service has been stopped after the trip ended. */
  readonly closed: Promise<void>;
}

let running = false;

/**
 * Starts the service for a trip whose end is `finished`. Returns null (and logs) if a service is
 * already running for another trip or if it could not start. Never throws.
 */
export async function startTripForeground(finished: Promise<void>, deps: TripForegroundDeps): Promise<TripForegroundHandle | null> {
  if (running) {
    logWarn('trip_foreground', 'service already running; start ignored');
    return null;
  }
  running = true;
  const settled = finished.then(
    () => 'finished',
    () => 'failed'
  );
  let lastStatus: TripStatus | null = null;
  let lastUpdateAt = Number.NEGATIVE_INFINITY;
  let ended = false;

  const push = (): void => {
    if (ended) return;
    lastUpdateAt = deps.now();
    deps.runner.update(tripNotificationText(lastStatus, deps.hasSession(), lastUpdateAt)).catch((error: unknown) => {
      logWarn('trip_foreground', 'notification update failed', errorMeta(error));
    });
  };

  try {
    await deps.runner.start(
      { title: TRIP_NOTIFICATION_TITLE, text: tripNotificationText(null, deps.hasSession(), deps.now()) },
      async () => {
        await settled;
      }
    );
  } catch (error) {
    running = false;
    logWarn('trip_foreground', 'service unavailable', errorMeta(error));
    deps.emit?.('fgs_error', { error: error instanceof Error ? error.message : String(error) });
    return null;
  }
  logInfo('trip_foreground', 'service started');
  deps.emit?.('fgs_start', null);

  const unsubscribe = deps.subscribeSession(() => push());

  const closed = settled.then(async (outcome) => {
    ended = true;
    unsubscribe();
    try {
      await deps.runner.stop();
      logInfo('trip_foreground', 'service stopped', { trip: outcome });
    } catch (error) {
      logWarn('trip_foreground', 'service stop failed', errorMeta(error));
    } finally {
      running = false;
    }
  });

  return {
    onStatus(status: TripStatus): void {
      lastStatus = status;
      if (deps.now() - lastUpdateAt >= NOTIFICATION_EVERY_MS) push();
    },
    closed
  };
}

/** Tests only. */
export function resetTripForegroundForTests(): void {
  running = false;
}
