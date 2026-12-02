import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { identifyCodes, fallbackVagSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Origen de la lista de sensores expuesta a la UI (RF1). */
export type CatalogSource = 'discovery' | 'fallback';

export interface IdentifiedCatalogResult {
  readonly sensors: readonly IdentifiedSensor[];
  readonly source: CatalogSource;
}

/** Fallback síncrono (CA2): identidades del catálogo VAG curado — pantallas nunca vacías. */
export function fallbackCatalog(): IdentifiedCatalogResult {
  return { sensors: fallbackVagSensors(DEFAULT_ECU_ADDRESS), source: 'fallback' };
}

/**
 * RF1, núcleo sin React: DiscoveredCode persistidos (SQLite, par vehículo/ECU
 * único de la app) × identifyCodes (0032). Sin descubrimiento, sin ningún
 * SUPPORTED, o ante error → fallback VAG. Nunca lanza (patrón
 * loadPinnedWidgets: resiliencia por degradación, no por excepción).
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
    // resiliente: cae al fallback
  }
  return fallbackCatalog();
}
