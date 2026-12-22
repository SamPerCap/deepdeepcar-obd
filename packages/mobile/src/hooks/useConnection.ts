import { useCallback, useEffect, useState } from 'react';
import { connectWithStages } from '@/services/connection_flow';
import { getSavedDevices, reconnectDevice } from '@/services/device_repository';
import { isSupervisorReconnecting } from '@/services/connection_supervisor';
import { useDeviceStore } from '@/store/device_store';
import { logInfo, logWarn, logError } from '@/lib/logger';

export interface UseConnectionResult {
  error: Error | null;
  /** Imperative trigger for the "Connect/Reconnect" quick action (SPEC 0025 CA6). */
  reconnect: () => Promise<void>;
}

/**
 * Auto-reconnects to the most recently used saved device on mount (CA6),
 * skipping the scan step entirely: it reads the backend's device list
 * (already ordered most-recent-first) and calls BLEScanner.connect()
 * directly with its address.
 *
 * SPEC 0025 §0.2: also exposes `reconnect()` so the Home quick action can
 * trigger the SAME logic imperatively (no setTimeout simulation). The
 * reconnection body is factored into `runReconnect(isCancelled)`, driven by the
 * mount effect's `cancelled` guard and by an always-false guard for the explicit
 * user-invoked call.
 *
 * Android's Back button destroys the screen but not the process (a trip keeps
 * recording), so a mount can find a live session: it is kept, not replaced.
 */
export function useConnection(): UseConnectionResult {
  const [error, setError] = useState<Error | null>(null);
  const setConnectionStatus = useDeviceStore((state) => state.setConnectionStatus);
  const setConnectedDeviceName = useDeviceStore((state) => state.setConnectedDeviceName);
  const setActiveSession = useDeviceStore((state) => state.setActiveSession);

  const runReconnect = useCallback(
    async (isCancelled: () => boolean): Promise<void> => {
      let savedDevices;
      try {
        savedDevices = await getSavedDevices();
      } catch (e) {
        // Lookup itself failed (e.g. SQLite error): nothing to reconnect
        // to, and we must not attempt connect() with stale/no data.
        logWarn('useConnection', 'saved-devices lookup failed; skipping reconnect', { error: String(e) });
        return;
      }

      const mostRecent = savedDevices[0];
      if (!mostRecent || isCancelled()) {
        if (!mostRecent) logInfo('useConnection', 'no saved device to reconnect');
        setConnectionStatus('disconnected');
        return;
      }

      setConnectionStatus('connecting');

      try {
        logInfo('useConnection', 'reconnecting', { address: mostRecent.address });
        const session = await connectWithStages(mostRecent.address, useDeviceStore.getState().setConnectionProgress);
        if (isCancelled()) {
          await session.connector.disconnect().catch(() => undefined);
          return;
        }
        setActiveSession(session);
        useDeviceStore.getState().setOfflineDemo(false);
        setConnectedDeviceName(mostRecent.name);
        setConnectionStatus('connected');
        logInfo('useConnection', 'reconnected', { name: mostRecent.name });
        void reconnectDevice(mostRecent.address); // bump recency, fire-and-forget
      } catch (connectError) {
        logError('useConnection', 'reconnect failed', { error: String(connectError) });
        if (isCancelled()) {
          return;
        }
        setActiveSession(null);
        setConnectionStatus('disconnected');
        setError(connectError instanceof Error ? connectError : new Error(String(connectError)));
      }
    },
    [setConnectionStatus, setConnectedDeviceName, setActiveSession]
  );

  const reconnect = useCallback((): Promise<void> => runReconnect(() => false), [runReconnect]);

  useEffect(() => {
    if (useDeviceStore.getState().activeSession || isSupervisorReconnecting()) {
      logInfo('useConnection', 'session already live or being restored; no auto-reconnect');
      return;
    }
    let cancelled = false;
    void runReconnect(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [runReconnect]);

  return { error, reconnect };
}
