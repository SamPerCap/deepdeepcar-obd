import { AppState, type AppStateStatus } from 'react-native';
import { logInfo } from '@/lib/logger';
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
  // SPEC 0078 RF5: one log row per transition, so a bundle shows when the app left the foreground.
  let previous: AppStateStatus = AppState.currentState;
  AppState.addEventListener('change', (state: AppStateStatus) => {
    if (state !== previous) logInfo('app_state', 'transition', { from: previous, to: state });
    previous = state;
    if (state !== 'active') void flushLogs();
  });
}

/** Solo tests. */
export function resetStartupHousekeepingForTests(): void {
  installed = false;
}
