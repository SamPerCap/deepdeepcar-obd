import { logZodError } from '@/lib/logger';
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { obdStandardCatalogSchema, vagDidCatalogSchema } from '@/infrastructure/sensor_catalog_schema';
import obdStandardCatalogJson from '@/infrastructure/obd_standard_catalog.json';
import vagDidCatalogJson from '@/infrastructure/vag_did_catalog.json';

/**
 * Loads the identification catalogs bundled by Metro (static
 * imports, no fs - same pattern as the old odx_formula_loader).
 * Validates with Zod and memoizes: the JSON is parsed once per process.
 * OCP: adding a sensor = adding a JSON entry, zero code changes.
 */

let standardCache: readonly SensorDefinition[] | null = null;
let vagCache: readonly SensorDefinition[] | null = null;
let indexCache: ReadonlyMap<string, SensorDefinition> | null = null;

function summarizeZodError(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

/** The 18 standard OBD-II Mode 01 PIDs (RF2). */
export function loadStandardCatalog(): readonly SensorDefinition[] {
  if (!standardCache) {
    const result = obdStandardCatalogSchema.safeParse(obdStandardCatalogJson);
    if (!result.success) {
      logZodError('sensor_catalog', result.error, { source: 'obd_standard_catalog.json' });
      throw new InvalidFormulaConfigError(`obd_standard_catalog: ${summarizeZodError(result.error)}`);
    }
    standardCache = result.data;
  }
  return standardCache;
}

/** The curated VAG catalog (RF3), in file order (IDE00193 first). */
export function loadVagCatalog(): readonly SensorDefinition[] {
  if (!vagCache) {
    const result = vagDidCatalogSchema.safeParse(vagDidCatalogJson);
    if (!result.success) {
      logZodError('sensor_catalog', result.error, { source: 'vag_did_catalog.json' });
      throw new InvalidFormulaConfigError(`vag_did_catalog: ${summarizeZodError(result.error)}`);
    }
    vagCache = result.data;
  }
  return vagCache;
}

/** Cross-reference index 'kind:code' → definition, over BOTH catalogs (RF4). */
export function catalogIndex(): ReadonlyMap<string, SensorDefinition> {
  if (!indexCache) {
    const all = [...loadStandardCatalog(), ...loadVagCatalog()];
    indexCache = new Map(all.map((def): [string, SensorDefinition] => [sensorKey(def.kind, def.code), def]));
  }
  return indexCache;
}

/**
 * Bridge to the existing ODX pattern: catalog definition → ODXFormula that
 * ODXTranslator/formulaStrategies already know how to run (OCP, zero rewrites).
 */
export function toOdxFormula(def: SensorDefinition): ODXFormula {
  if (def.decode.type === 'BITFIELD') {
    return { name: def.name, type: 'BITFIELD', bitPosition: def.decode.bitPosition, unit: def.unit };
  }
  if (def.min === undefined || def.max === undefined) {
    throw new InvalidFormulaConfigError(`entry ${def.kind}:${def.code} lacks min/max for its normalRange`);
  }
  const normalRange = { min: def.min, max: def.max };
  if (def.decode.type === 'LINEAR') {
    return { name: def.name, type: 'LINEAR', scale: def.decode.scale, offset: def.decode.offset, unit: def.unit, normalRange };
  }
  return {
    name: def.name,
    type: 'BYTES_LINEAR',
    bytes: def.decode.bytes,
    mul: def.decode.mul,
    div: def.decode.div,
    offset: def.decode.offset,
    ...(def.decode.signed === true ? { signed: true } : {}),
    unit: def.unit,
    normalRange
  };
}
