import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { useDeviceStore } from '@/store/device_store';
import { useTripStore } from '@/store/trip_store';
import { cancelPendingTransportOps } from '@/services/sensor_reader';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { errorMeta } from '@/lib/error_meta';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { logError, logInfo, logWarn } from '@/lib/logger';

/**
 * Audit 2026-11-29 C2 — watches the store's active session. When the pipe
 * reports a link drop (not a requested disconnect): stops the UDS
 * keep-alive, clears the session, sets the state to «connecting» and reconnects with
 * backoff. If the attempts run out, «disconnected», except during a trip: then it keeps trying every
 * TRIP_RETRY_MS until the trip ends (its auto-stop bounds the wait). Everything is logged.
 *
 * It hooks in by subscribing to the store, so the three places that connect
 * (useConnection, DevicesScreen, recording settings) do not change.
 */
export interface SupervisorDeps {
  reconnect: (address: string) => Promise<VgateStack>;
  sleep: (ms: number) => Promise<void>;
  /** Wait before each attempt; its length is the number of attempts outside a trip. */
  backoffMs: readonly number[];
  /** Wait before each further attempt while a trip is being logged. */
  tripRetryMs: number;
  isTripActive: () => boolean;
}

export const DEFAULT_BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000, 16000];
export const TRIP_RETRY_MS = 45_000;

let unsubscribeStore: (() => void) | null = null;
let watched: { stack: VgateStack; stop: () => void } | null = null;
let deps: SupervisorDeps | null = null;
/** Reconnection generation: a manual connection or a stop invalidates the loop in progress. */
let generation = 0;
/** Generation of the backoff loop in progress; null = none. */
let loopGeneration: number | null = null;
/** Attempt of that loop on the air, including the closing of a link that arrived too late. */
let attemptInFlight: Promise<VgateStack | null> | null = null;

/** true while this supervisor is retrying a dropped link: nobody else should connect automatically. */
export function isSupervisorReconnecting(): boolean {
  return loopGeneration !== null && loopGeneration === generation;
}

function defaultDeps(): SupervisorDeps {
  return {
    // lazy require: connection_session imports this module (avoids the load cycle).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    reconnect: (address) => require('@/services/connection_session').establishSession(address),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    backoffMs: DEFAULT_BACKOFF_MS,
    tripRetryMs: TRIP_RETRY_MS,
    isTripActive: () => useTripStore.getState().status?.active === true
  };
}

/** Starts the supervisor only once (idempotent). `overrides` only for tests. */
export function ensureConnectionSupervisor(overrides?: Partial<SupervisorDeps>): void {
  if (overrides) deps = { ...defaultDeps(), ...overrides };
  if (unsubscribeStore) return;
  if (!deps) deps = defaultDeps();
  unsubscribeStore = useDeviceStore.subscribe((state) => watch(state.activeSession));
  watch(useDeviceStore.getState().activeSession);
}

/** Solo tests: desengancha todo. */
export function stopConnectionSupervisor(): void {
  generation++;
  unsubscribeStore?.();
  unsubscribeStore = null;
  watched?.stop();
  watched = null;
  deps = null;
  useDeviceStore.getState().setReconnecting(false);
}

/**
 * Leaves the adapter free: stops the automatic retries, waits for the attempt on the air and closes the
 * live session. Every new connection starts here, so there are never two links or two attempts at once.
 */
export async function releaseConnection(): Promise<void> {
  if (isSupervisorReconnecting()) {
    generation++;
    loopGeneration = null;
    useDeviceStore.getState().setReconnecting(false);
  }
  await attemptInFlight?.catch(() => undefined);
  const store = useDeviceStore.getState();
  const stack = store.activeSession;
  if (!stack) return;
  logInfo('connection_supervisor', 'releasing the current session', { address: stack.address });
  store.setActiveSession(null);
  stack.handler.dispose?.();
  disposeEcuSessions(stack);
  cancelPendingTransportOps(new ConnectionError('La conexión se ha cerrado.'));
  await stack.connector.disconnect().catch(() => undefined);
}

function watch(stack: VgateStack | null): void {
  if (watched?.stack === stack) return;
  // SPEC 0057: the session being left (manual disconnect or replaced) stops its ECU keep-alives.
  if (watched) disposeEcuSessions(watched.stack);
  watched?.stop();
  watched = null;
  if (!stack) return;
  if (typeof stack.connector.onLinkLost !== 'function') return; // test doubles without a link
  generation++; // a new session cancels any pending reconnection
  if (useDeviceStore.getState().reconnecting) useDeviceStore.getState().setReconnecting(false);
  const stop = stack.connector.onLinkLost((error) => void onLinkLost(stack, error));
  watched = { stack, stop };
}

async function onLinkLost(stack: VgateStack, error: Error): Promise<void> {
  const store = useDeviceStore.getState();
  if (store.activeSession !== stack) return;
  watched?.stop();
  watched = null;
  stack.handler.dispose?.();
  disposeEcuSessions(stack); // SPEC 0057: keep-alive of the other ECUs' sessions
  store.setActiveSession(null);
  cancelPendingTransportOps(error); // P1-4: no orphan operations against the dead session
  const address = stack.address;
  logWarn('connection_supervisor', 'link lost; session cleared', { address, ...errorMeta(error) });
  if (!address || !deps) {
    store.setConnectionStatus('disconnected');
    return;
  }
  store.setConnectionStatus('connecting');
  await reconnectWithBackoff(address, deps);
}

async function reconnectWithBackoff(address: string, d: SupervisorDeps): Promise<void> {
  const myGeneration = ++generation;
  loopGeneration = myGeneration;
  useDeviceStore.getState().setReconnecting(true);
  let attempt = 0;
  for (; attempt < d.backoffMs.length || d.isTripActive(); attempt++) {
    const slow = attempt >= d.backoffMs.length;
    await d.sleep(slow ? d.tripRetryMs : d.backoffMs[attempt]);
    if (myGeneration !== generation) return; // another connection took over
    if (slow && !d.isTripActive()) break; // the trip ended while waiting
    logInfo('connection_supervisor', 'reconnect attempt', { address, attempt: attempt + 1, of: d.backoffMs.length });
    try {
      const stack = await tryOnce(address, d, () => myGeneration === generation);
      if (myGeneration !== generation) {
        await stack?.connector.disconnect().catch(() => undefined);
        return;
      }
      if (!stack) return;
      loopGeneration = null;
      const store = useDeviceStore.getState();
      store.setReconnecting(false);
      store.setActiveSession(stack);
      store.setConnectionStatus('connected');
      logInfo('connection_supervisor', 'reconnected', { address, attempt: attempt + 1 });
      return;
    } catch (error) {
      logWarn('connection_supervisor', 'reconnect attempt failed', { address, attempt: attempt + 1, ...errorMeta(error) });
    }
  }
  if (myGeneration !== generation) return;
  loopGeneration = null;
  logError('connection_supervisor', 'reconnect gave up', { address, attempts: attempt });
  useDeviceStore.getState().setReconnecting(false);
  useDeviceStore.getState().setConnectionStatus('disconnected');
}

/** One attempt; null when it was overtaken meanwhile (its link is closed before resolving). */
async function tryOnce(address: string, d: SupervisorDeps, current: () => boolean): Promise<VgateStack | null> {
  const run = (async (): Promise<VgateStack | null> => {
    const stack = await d.reconnect(address);
    if (current()) return stack;
    await stack.connector.disconnect().catch(() => undefined);
    return null;
  })();
  attemptInFlight = run;
  try {
    return await run;
  } finally {
    if (attemptInFlight === run) attemptInFlight = null;
  }
}
