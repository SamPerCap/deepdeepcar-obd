/**
 * Conexión sin adaptador: demo (replay, `DEMO_ADDRESS`) o simulador (`SIM:<id>`).
 * Compartida por Home (bloque C, U3) y Ajustes (SPEC 0044). No toca el interruptor
 * «Modo demo»: el pipe se elige por dirección en `selectPipeFactory`.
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
