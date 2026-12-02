import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadVagCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';

/**
 * SPEC 0032: odx_formulas.json migró a vag_did_catalog.json (única fuente de
 * verdad). Este loader conserva su contrato EXACTO — mismas claves
 * ('IDE00193'...) y mismas formas ODXFormula — derivándolo del catálogo VAG,
 * de modo que sensor_reader.ts/ODXTranslator siguen funcionando sin cambios.
 * Sigue fallando-rápido a InvalidFormulaConfigError (desde loadVagCatalog).
 */
export function loadOdxFormulas(): ReadonlyMap<string, ODXFormula> {
  return new Map(loadVagCatalog().map((def): [string, ODXFormula] => [def.odxId ?? def.code, toOdxFormula(def)]));
}
