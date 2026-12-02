import { DiscoveryReport } from '@/core/value_objects/discovery_report';

/**
 * Persists and retrieves discovery reports per `(vehicleId, ecuAddress)`.
 * `load` returns null when no catalog exists for the pair.
 */
export interface ICodeCatalogRepository {
  save(report: DiscoveryReport): Promise<void>;
  load(vehicleId: string, ecuAddress: string): Promise<DiscoveryReport | null>;
}
