import fs from 'fs';
import path from 'path';
import { unmanaged } from 'inversify';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import { DiscoveryReport, DiscoveryReportProps } from '@/core/value_objects/discovery_report';
import { CatalogPersistenceError } from '@/core/exceptions/catalog_persistence_error';

/**
 * Default catalog directory, resolved relative to the loaded module (works
 * from src/ under ts-node and dist/ after build).
 */
export const DEFAULT_CATALOG_DIR = path.join(__dirname, 'catalog');

const UNSAFE_SEGMENT = /[^A-Za-z0-9_.-]/g;
/** Collapse any run of 2+ dots so `..` can never survive into a filename (traversal defense-in-depth). */
const DOT_RUN = /\.{2,}/g;

/**
 * File-backed catalog repository. One JSON file per `(vehicleId, ecuAddress)`
 * pair, named `${vehicle}__${ecu}.json` with each segment sanitized to
 * prevent path traversal. Reads/writes at call time; wraps any fs/parse
 * failure in a single CatalogPersistenceError (odx_formula_loader idiom).
 */
export class FileCodeCatalogRepository implements ICodeCatalogRepository {
  constructor(@unmanaged() private readonly baseDir: string = DEFAULT_CATALOG_DIR) {}

  async save(report: DiscoveryReport): Promise<void> {
    const filePath = this.pathFor(report.vehicleId, report.ecuAddress);
    try {
      fs.mkdirSync(this.baseDir, { recursive: true });
      fs.writeFileSync(filePath, JSON.stringify(report.toJSON(), null, 2), 'utf-8');
    } catch (error) {
      throw new CatalogPersistenceError(`Could not write catalog to "${filePath}": ${String(error)}`, error);
    }
  }

  async load(vehicleId: string, ecuAddress: string): Promise<DiscoveryReport | null> {
    const filePath = this.pathFor(vehicleId, ecuAddress);
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as DiscoveryReportProps;
      return DiscoveryReport.fromJSON(parsed);
    } catch (error) {
      throw new CatalogPersistenceError(`Could not read/parse catalog at "${filePath}": ${String(error)}`, error);
    }
  }

  private pathFor(vehicleId: string, ecuAddress: string): string {
    const safe = (s: string): string => s.replace(UNSAFE_SEGMENT, '_').replace(DOT_RUN, '_');
    return path.join(this.baseDir, `${safe(vehicleId)}__${safe(ecuAddress)}.json`);
  }
}
