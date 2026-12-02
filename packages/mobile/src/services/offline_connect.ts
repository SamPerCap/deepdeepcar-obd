/**
 * Connection without an adapter: demo (replay, `DEMO_ADDRESS`) or simulator (`SIM:<id>`).
 * Shared by Home (block C, U3) and Settings (SPEC 0044). Does not touch the
 * «Modo demo» switch: the pipe is chosen by address in `selectPipeFactory`.
 */
import { useDeviceStore } from '@/store/device_store';
import { connectWithStages } from '@/services/connection_flow';
import { logInfo } from '@/lib/logger';

export async function connectOffline(address: string, name: string): Promise<void> {
  const store = useDeviceStore.getState();
  logInfo('offline_connect', 'offline connect', { address });
  store.setConnectionStatus('connecting');
  try {
    const session = await connectWithStages(address, useDeviceStore.getState().setConnectionProgress);
    store.setActiveSession(session);
    store.setConnectedDeviceName(name);
    store.setOfflineDemo(true);
    store.setConnectionStatus('connected');
  } catch (e) {
    store.setActiveSession(null);
    store.setOfflineDemo(false);
    store.setConnectionStatus('disconnected');
    throw e;
  }
}
