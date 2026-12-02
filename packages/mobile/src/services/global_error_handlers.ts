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
 * SPEC 0054 RF7 — logs uncaught JS errors (chaining the previous
 * handler, which in RN shows the red screen / closes the app) and promises
 * rejected without catch (Hermes tracker). It also mirrors the store's
 * connection state into the log context. Idempotent.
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
    // On disconnect, that session's recording is already closed: later logs do not belong to it.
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
