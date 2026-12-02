import { AppState, type AppStateStatus } from 'react-native';
import { flushLogs, purgeOld } from '@/services/log_repository';
import { useVehicleProfileStore } from '@/store/vehicle_profile_store';

let installed = false;

/**
 * Startup housekeeping (audit 2026-11-29, R2; §36: production call-site fixed in
 * `App.tsx`). Purges the logs on startup (besides every LOG_PURGE_EVERY rows in
 * `flushLogs`) and flushes the log queue when the app goes to the background, so the
 * last batch is not lost if Android kills the process. Idempotent; never throws.
 */
export function runStartupHousekeeping(): void {
  if (installed) return;
  installed = true;
  void purgeOld();
  void useVehicleProfileStore.getState().hydrate(); // P1-5: chosen voltage profile
  AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state !== 'active') void flushLogs();
  });
}

/** Solo tests. */
export function resetStartupHousekeepingForTests(): void {
  installed = false;
}
