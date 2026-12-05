import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { identifyCodes, fallbackEssentialSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Origin of the sensor list exposed to the UI (RF1). */
export type CatalogSource = 'discovery' | 'fallback';

export interface IdentifiedCatalogResult {
  readonly sensors: readonly IdentifiedSensor[];
  readonly source: CatalogSource;
}

/** Synchronous fallback (CA2): identities of the essential standard PIDs — screens never empty. */
export function fallbackCatalog(): IdentifiedCatalogResult {
  return { sensors: fallbackEssentialSensors(DEFAULT_ECU_ADDRESS), source: 'fallback' };
}

/**
 * RF1, React-free core: persisted DiscoveredCode (SQLite, single vehicle/ECU pair
 * of the app) × identifyCodes (0032). Without discovery, without any
 * SUPPORTED, or on error → essential-PID fallback. Never throws (pattern
 * loadPinnedWidgets: resilience by degradation, not by exception).
 */
export async function loadIdentifiedCatalog(): Promise<IdentifiedCatalogResult> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    if (report) {
      const sensors = identifyCodes(report.codes);
      if (sensors.length > 0) {
        return { sensors, source: 'discovery' };
      }
    }
  } catch {
    // resilient: falls back
  }
  return fallbackCatalog();
}
