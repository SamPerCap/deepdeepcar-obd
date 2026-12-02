import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { buildExplorerItems, type ExplorerItem } from '@/lib/explorer_view';

/**
 * UI paso 4: filas del Explorador = TODOS los códigos del discovery persistido
 * (también los no compatibles, a diferencia de useIdentifiedCatalog, que solo
 * da los SUPPORTED) cruzados con el catálogo unificado. Sin discovery, lista
 * vacía: el Explorador no inventa códigos descubiertos. Nunca lanza.
 */
export async function loadExplorerItems(): Promise<ExplorerItem[]> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    return report ? buildExplorerItems(report.codes, catalogIndex()) : [];
  } catch {
    return [];
  }
}
