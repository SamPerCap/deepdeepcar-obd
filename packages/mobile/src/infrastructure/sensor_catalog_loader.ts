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
 * Carga los catálogos de identificación empaquetados por Metro (imports
 * estáticos, sin fs — mismo patrón que el antiguo odx_formula_loader).
 * Valida con Zod y memoiza: el JSON se parsea una única vez por proceso.
 * OCP: añadir un sensor = añadir una entrada JSON, cero cambios de código.
 */

let standardCache: readonly SensorDefinition[] | null = null;
let vagCache: readonly SensorDefinition[] | null = null;
let indexCache: ReadonlyMap<string, SensorDefinition> | null = null;

function summarizeZodError(error: ZodError): string {
  return error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ');
}

/** Los 18 PIDs estándar OBD-II Mode 01 (RF2). */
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

/** El catálogo VAG curado (RF3), en orden de fichero (IDE00193 primero). */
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

/** Índice de cruce 'kind:code' → definición, sobre AMBOS catálogos (RF4). */
export function catalogIndex(): ReadonlyMap<string, SensorDefinition> {
  if (!indexCache) {
    const all = [...loadStandardCatalog(), ...loadVagCatalog()];
    indexCache = new Map(all.map((def): [string, SensorDefinition] => [sensorKey(def.kind, def.code), def]));
  }
  return indexCache;
}

/**
 * Puente al patrón ODX existente: definición del catálogo → ODXFormula que
 * ODXTranslator/formulaStrategies ya saben ejecutar (OCP, cero reescrituras).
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
    unit: def.unit,
    normalRange
  };
}
