import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { useDeviceStore } from '@/store/device_store';
import { cancelPendingTransportOps } from '@/services/sensor_reader';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { errorMeta } from '@/lib/error_meta';
import { logError, logInfo, logWarn } from '@/lib/logger';

/**
 * Audit 2026-11-29 C2 — watches the store's active session. When the pipe
 * reports a link drop (not a requested disconnect): stops the UDS
 * keep-alive, clears the session, sets the state to «connecting» and reconnects with
 * backoff. If the attempts run out, «disconnected». Everything is logged.
 *
 * It hooks in by subscribing to the store, so the three places that connect
 * (useConnection, DevicesScreen, recording settings) do not change.
 */
export interface SupervisorDeps {
  reconnect: (address: string) => Promise<VgateStack>;
  sleep: (ms: number) => Promise<void>;
  /** Wait before each attempt; its length is the number of attempts. */
  backoffMs: readonly number[];
}

export const DEFAULT_BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000, 16000];

let unsubscribeStore: (() => void) | null = null;
let watched: { stack: VgateStack; stop: () => void } | null = null;
let deps: SupervisorDeps | null = null;
/** Reconnection generation: a manual connection or a stop invalidates the loop in progress. */
let generation = 0;
/** Generation of the backoff loop in progress; null = none. */
let loopGeneration: number | null = null;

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
    backoffMs: DEFAULT_BACKOFF_MS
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
  for (let attempt = 0; attempt < d.backoffMs.length; attempt++) {
    await d.sleep(d.backoffMs[attempt]);
    if (myGeneration !== generation) return; // another connection took over
    logInfo('connection_supervisor', 'reconnect attempt', { address, attempt: attempt + 1, of: d.backoffMs.length });
    try {
      const stack = await d.reconnect(address);
      if (myGeneration !== generation) {
        await stack.connector.disconnect().catch(() => undefined);
        return;
      }
      loopGeneration = null;
      const store = useDeviceStore.getState();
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
  logError('connection_supervisor', 'reconnect gave up', { address, attempts: d.backoffMs.length });
  useDeviceStore.getState().setConnectionStatus('disconnected');
}
