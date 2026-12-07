import { Platform } from 'react-native';
import { execAsync, initConnectionTables } from '@/db/database';
import { DISCOVERED_CODES_TABLE } from '@/db/schema';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';
import { summarizeDiscovery, type DiscoveredCodeSummaryRow, type DiscoveryEcuSummary } from '@/lib/discovery_summary';
import { loadObdbCatalog, loadStandardCatalog, loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { getDemoMode, getRecordingEnabled } from '@/services/session_recording_repository';
import { loadPinnedWidgets } from '@/services/widget_repository';
import { useCopilotStore } from '@/store/copilot_store';
import { loadSweepExport } from '@/services/did_sweep_repository';
import { toBundleDidSweep, type BundleDidSweep } from '@/lib/did_sweep_format';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';

/** SPEC 0064 RF4 — what the app looked like when the bundle was exported. Each field is null if its source failed. */
export interface BundleContext {
  device: {
    os: string;
    osVersion: string | number;
    manufacturer: string | null;
    model: string | null;
    androidRelease: string | null;
  } | null;
  settings: { recordingEnabled: boolean; demoMode: boolean; copilot: boolean } | null;
  pinnedWidgets: string[] | null;
  catalog: { obdStandard: number; obdb: number; vag: number } | null;
  discovery: DiscoveryEcuSummary[] | null;
  /** SPEC 0065 RF5: exploratory DID sweep (progress, per-chunk statistics, every positive answer raw). */
  didSweep: BundleDidSweep | null;
}

async function safe<T>(field: string, fn: () => T | Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (error) {
    logWarn('diagnostics_export', 'context field unavailable', { field, ...errorMeta(error) });
    return null;
  }
}

function deviceInfo(): NonNullable<BundleContext['device']> {
  // Only model-level data: never Serial, Fingerprint or the device name.
  const c = (Platform as { constants?: Record<string, unknown> }).constants ?? {};
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  return {
    os: Platform.OS,
    osVersion: Platform.Version,
    manufacturer: str(c.Manufacturer),
    model: str(c.Model),
    androidRelease: str(c.Release)
  };
}

async function discoverySummary(): Promise<DiscoveryEcuSummary[]> {
  await initConnectionTables();
  const result = await execAsync(
    `SELECT vehicle_id, ecu_address, kind, id, status, nrc, last_seen_at FROM ${DISCOVERED_CODES_TABLE} ORDER BY vehicle_id, ecu_address`
  );
  return summarizeDiscovery(result.rows._array as DiscoveredCodeSummaryRow[]);
}

/** Collects the context block; never throws (a failing source leaves its field null). */
export async function collectBundleContext(): Promise<BundleContext> {
  return {
    device: await safe('device', deviceInfo),
    settings: await safe('settings', async () => ({
      recordingEnabled: await getRecordingEnabled(),
      demoMode: await getDemoMode(),
      copilot: useCopilotStore.getState().enabled
    })),
    pinnedWidgets: await safe('pinnedWidgets', loadPinnedWidgets),
    catalog: await safe('catalog', () => ({
      obdStandard: loadStandardCatalog().length,
      obdb: loadObdbCatalog().length,
      vag: loadVagCatalog().length
    })),
    discovery: await safe('discovery', discoverySummary),
    didSweep: await safe('didSweep', async () => toBundleDidSweep(await loadSweepExport(LOCAL_VEHICLE_ID)))
  };
}
