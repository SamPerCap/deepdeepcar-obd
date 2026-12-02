import { AppState, type AppStateStatus } from 'react-native';
import { flushLogs, purgeOld } from '@/services/log_repository';
import { useVehicleProfileStore } from '@/store/vehicle_profile_store';

let installed = false;

/**
 * Housekeeping de arranque (auditoría 2026-11-29, R2; §36: call-site de producción fijo en
 * `App.tsx`). Purga los logs al arrancar (además de cada LOG_PURGE_EVERY filas en
 * `flushLogs`) y vuelca la cola de logs cuando la app pasa a segundo plano, para no perder
 * el último lote si Android mata el proceso. Idempotente; nunca lanza.
 */
export function runStartupHousekeeping(): void {
  if (installed) return;
  installed = true;
  void purgeOld();
  void useVehicleProfileStore.getState().hydrate(); // P1-5: perfil de tensión elegido
  AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state !== 'active') void flushLogs();
  });
}

/** Solo tests. */
export function resetStartupHousekeepingForTests(): void {
  installed = false;
}
