import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import { setLogContext, type ConnectionPhase } from '@/lib/log_context';
import { useDeviceStore, type ConnectionStatus } from '@/store/device_store';

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
interface ErrorUtilsLike {
  getGlobalHandler(): GlobalHandler;
  setGlobalHandler(handler: GlobalHandler): void;
}
interface HermesLike {
  enablePromiseRejectionTracker?(opts: {
    allRejections: boolean;
    onUnhandled: (id: number, error: unknown) => void;
  }): void;
}

const PHASE: Record<ConnectionStatus, ConnectionPhase> = {
  connected: 'connected',
  connecting: 'connecting',
  disconnected: 'idle'
};

let installed = false;

/**
 * SPEC 0054 RF7 — registra errores JS no capturados (encadenando el handler
 * previo, que en RN muestra la pantalla roja / cierra la app) y promesas
 * rechazadas sin catch (tracker de Hermes). También refleja el estado de
 * conexión del store en el contexto de log. Idempotente.
 */
export function installGlobalErrorHandlers(
  errorUtils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
  hermes: HermesLike | undefined = (globalThis as { HermesInternal?: HermesLike }).HermesInternal
): void {
  if (installed) return;
  installed = true;
  if (errorUtils) {
    const previous = errorUtils.getGlobalHandler();
    errorUtils.setGlobalHandler((error, isFatal) => {
      logError('global', isFatal ? 'fatal uncaught error' : 'uncaught error', {
        ...errorMeta(error),
        stack: error instanceof Error ? error.stack?.slice(0, 2000) : undefined,
        isFatal: Boolean(isFatal)
      });
      previous(error, isFatal);
    });
  }
  hermes?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (id, error) =>
      logError('global', 'unhandled promise rejection', {
        rejectionId: id,
        ...errorMeta(error),
        stack: error instanceof Error ? error.stack?.slice(0, 2000) : undefined
      })
  });
  setLogContext({ connection: PHASE[useDeviceStore.getState().connectionStatus] });
  useDeviceStore.subscribe((state) =>
    // Al desconectar, la grabación de esa sesión ya está cerrada: los logs siguientes no le pertenecen.
    setLogContext(
      state.connectionStatus === 'disconnected'
        ? { connection: 'idle', sessionId: null }
        : { connection: PHASE[state.connectionStatus] }
    )
  );
}

/** Solo tests. */
export function resetGlobalErrorHandlersForTest(): void {
  installed = false;
}
