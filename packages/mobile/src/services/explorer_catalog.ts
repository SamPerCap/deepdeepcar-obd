import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { buildExplorerItems, type ExplorerItem } from '@/lib/explorer_view';

/**
 * UI step 4: Explorer rows = ALL the codes of the persisted discovery
 * (also the unsupported ones, unlike useIdentifiedCatalog, which only
 * gives the SUPPORTED ones) crossed with the unified catalog. Without discovery, empty
 * list: the Explorer does not invent discovered codes. Never throws.
 */
export async function loadExplorerItems(): Promise<ExplorerItem[]> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    return report ? buildExplorerItems(report.codes, catalogIndex()) : [];
  } catch {
    return [];
  }
}
