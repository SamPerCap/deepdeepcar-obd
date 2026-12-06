import { loadDiscoveryReport, loadDiscoveryReports } from '@/services/discovery_repository';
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

/** SPEC 0062 RF5: catalog-identified sensors of every non-engine unit discovery found; [] on any failure. */
async function otherUnitsIdentified(): Promise<IdentifiedSensor[]> {
  try {
    const reports = await loadDiscoveryReports(LOCAL_VEHICLE_ID);
    return reports.filter((r) => r.ecuAddress !== DEFAULT_ECU_ADDRESS).flatMap((r) => identifyCodes(r.codes).filter((s) => s.identified));
  } catch {
    return [];
  }
}

/**
 * RF1, React-free core: persisted DiscoveredCode (SQLite, single vehicle) × identifyCodes (0032).
 * SPEC 0062 RF5: the engine's sensors (identified or not) first, then the catalog-identified sensors
 * of every other unit discovery found (their unidentified codes stay in «Sensores»). Without engine
 * discovery, without any SUPPORTED, or on error → essential-PID fallback. Never throws (pattern
 * loadPinnedWidgets: resilience by degradation, not by exception).
 */
export async function loadIdentifiedCatalog(): Promise<IdentifiedCatalogResult> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    if (report) {
      const sensors = identifyCodes(report.codes);
      if (sensors.length > 0) {
        return { sensors: [...sensors, ...(await otherUnitsIdentified())], source: 'discovery' };
      }
    }
  } catch {
    // resilient: falls back
  }
  return fallbackCatalog();
}
