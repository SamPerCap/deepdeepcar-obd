import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

/**
 * SPEC 0032: odx_formulas.json migrated to vag_did_catalog.json (single source of
 * truth). This loader keeps its EXACT contract - same keys
 * ('IDE00193'...) and same ODXFormula shapes - deriving it from the VAG catalog,
 * so sensor_reader.ts/ODXTranslator keep working unchanged.
 * Still fails fast with InvalidFormulaConfigError (from loadVagCatalog).
 */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  return new Map(loadVagCatalog().map((def): [string, ODXFormula] => [def.odxId ?? def.code, toOdxFormula(def)]));
}
