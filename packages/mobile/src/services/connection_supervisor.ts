import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { useDeviceStore } from '@/store/device_store';
import { cancelPendingTransportOps } from '@/services/sensor_reader';
import { errorMeta } from '@/lib/error_meta';
import { logError, logInfo, logWarn } from '@/lib/logger';

/**
 * Auditoría 2026-11-29 C2 — vigila la sesión activa del store. Cuando el pipe
 * avisa de un corte del enlace (no un disconnect pedido): para el keep-alive
 * UDS, limpia la sesión, pone el estado en «connecting» y reconecta con
 * backoff. Si se agotan los intentos, «disconnected». Todo queda en el log.
 *
 * Se engancha por suscripción al store, así los tres sitios que conectan
 * (useConnection, DevicesScreen, ajustes de grabación) no cambian.
 */
export interface SupervisorDeps {
  reconnect: (address: string) => Promise<VgateStack>;
  sleep: (ms: number) => Promise<void>;
  /** Espera antes de cada intento; su longitud es el número de intentos. */
  backoffMs: readonly number[];
}

export const DEFAULT_BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000, 16000];

let unsubscribeStore: (() => void) | null = null;
let watched: { stack: VgateStack; stop: () => void } | null = null;
let deps: SupervisorDeps | null = null;
/** Generación de reconexión: una conexión manual o un stop invalidan el bucle en curso. */
let generation = 0;

function defaultDeps(): SupervisorDeps {
  return {
    // require perezoso: connection_session importa este módulo (evita el ciclo en la carga).
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    reconnect: (address) => require('@/services/connection_session').establishSession(address),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    backoffMs: DEFAULT_BACKOFF_MS
  };
}

/** Arranca el supervisor una sola vez (idempotente). `overrides` solo para tests. */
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
  watched?.stop();
  watched = null;
  if (!stack) return;
  if (typeof stack.connector.onLinkLost !== 'function') return; // dobles de test sin enlace
  generation++; // una sesión nueva cancela cualquier reconexión pendiente
  const stop = stack.connector.onLinkLost((error) => void onLinkLost(stack, error));
  watched = { stack, stop };
}

async function onLinkLost(stack: VgateStack, error: Error): Promise<void> {
  const store = useDeviceStore.getState();
  if (store.activeSession !== stack) return;
  watched?.stop();
  watched = null;
  stack.handler.dispose?.();
  store.setActiveSession(null);
  cancelPendingTransportOps(error); // P1-4: sin operaciones huérfanas contra la sesión muerta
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
  for (let attempt = 0; attempt < d.backoffMs.length; attempt++) {
    await d.sleep(d.backoffMs[attempt]);
    if (myGeneration !== generation) return; // otra conexión tomó el relevo
    logInfo('connection_supervisor', 'reconnect attempt', { address, attempt: attempt + 1, of: d.backoffMs.length });
    try {
      const stack = await d.reconnect(address);
      if (myGeneration !== generation) {
        await stack.connector.disconnect().catch(() => undefined);
        return;
      }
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
  logError('connection_supervisor', 'reconnect gave up', { address, attempts: d.backoffMs.length });
  useDeviceStore.getState().setConnectionStatus('disconnected');
}
