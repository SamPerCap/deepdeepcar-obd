import { loadDiscoveryReports } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID } from '@/services/discovery_runner';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { loadVagCandidates } from '@/infrastructure/vag_candidate_loader';
import { buildExplorerItems, type ExplorerItem } from '@/lib/explorer_view';

/**
 * UI step 4: Explorer rows = ALL the codes of the persisted discovery
 * (also the unsupported ones, unlike useIdentifiedCatalog, which only
 * gives the SUPPORTED ones) crossed with the unified catalog. Without discovery, empty
 * list: the Explorer does not invent discovered codes. Never throws.
 */
export async function loadExplorerItems(): Promise<ExplorerItem[]> {
  try {
    // SPEC 0057: every ECU found by discovery (engine first), not only 7E0.
    const reports = await loadDiscoveryReports(LOCAL_VEHICLE_ID);
    return reports.flatMap((r) => buildExplorerItems(r.codes, catalogIndex(), loadVagCandidates()));
  } catch {
    return [];
  }
}
