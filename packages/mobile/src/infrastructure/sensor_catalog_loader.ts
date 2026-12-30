import { logZodError } from '@/lib/logger';
import { ZodError } from 'zod';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { definitionKey } from '@/core/value_objects/sensor_definition';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { obdbDidCatalogSchema, obdStandardCatalogSchema, vagDidCatalogSchema } from '@/infrastructure/sensor_catalog_schema';
import { confirmedCandidates } from '@/infrastructure/vag_candidate_loader';
import obdStandardCatalogJson from '@/infrastructure/obd_standard_catalog.json';
import vagDidCatalogJson from '@/infrastructure/vag_did_catalog.json';
import obdbDidCatalogJson from '@/infrastructure/obdb_did_catalog.json';

/**
 * Loads the identification catalogs bundled by Metro (static
 * imports, no fs - same pattern as the old odx_formula_loader).
 * Validates with Zod and memoizes: the JSON is parsed once per process.
 * OCP: adding a sensor = adding a JSON entry, zero code changes.
 */

let standardCache: readonly SensorDefinition[] | null = null;
let vagCache: readonly SensorDefinition[] | null = null;
let obdbCache: readonly SensorDefinition[] | null = null;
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

/**
 * SPEC 0059: engine-ECU DIDs from OBDb's Seat-Ibiza signalset (CC BY-SA 4.0, attribution in the file
 * and checked by the schema). No odxId: read raw (mode 22) and decoded from `decode`.
 */
export function loadObdbCatalog(): readonly SensorDefinition[] {
  if (!obdbCache) {
    const result = obdbDidCatalogSchema.safeParse(obdbDidCatalogJson);
    if (!result.success) {
      logZodError('sensor_catalog', result.error, { source: 'obdb_did_catalog.json' });
      throw new InvalidFormulaConfigError(`obdb_did_catalog: ${summarizeZodError(result.error)}`);
    }
    obdbCache = result.data.entries;
  }
  return obdbCache;
}

/**
 * Cross-reference index → definition, over ALL bundled catalogs (RF4, SPEC 0059) and the confirmed
 * candidates (SPEC 0085; probable and rejected ones never get here). Keys are
 * catalogKey: 'DID:11BD' for the engine, 'DID:2203@714' for another unit (SPEC 0062 RF1), so an
 * engine code never resolves to a cluster entry nor the other way round. A repeated
 * (kind, code, ecu) across catalogs is a catalog bug: fail fast instead of silently shadowing one.
 */
export function catalogIndex(): ReadonlyMap<string, SensorDefinition> {
  if (!indexCache) {
    const all = [...loadStandardCatalog(), ...loadVagCatalog(), ...loadObdbCatalog(), ...confirmedCandidates()];
    const index = new Map<string, SensorDefinition>();
    for (const def of all) {
      const key = definitionKey(def);
      if (index.has(key)) throw new InvalidFormulaConfigError(`duplicate catalog code ${key} (${index.get(key)?.source} / ${def.source})`);
      index.set(key, def);
    }
    indexCache = index;
  }
  return indexCache;
}

function probedDids(): SensorDefinition[] {
  return [...loadVagCatalog(), ...loadObdbCatalog(), ...confirmedCandidates()].filter((def) => def.kind === 'DID' && def.deprecated === undefined);
}

/**
 * SPEC 0059 RF5: DIDs of the catalog (VAG curated + OBDb) that the engine discovery probes by id.
 * SPEC 0062: engine entries only (other units have their own list) and never a deprecated one.
 */
export function engineCatalogDids(): number[] {
  return probedDids()
    .filter((def) => (def.ecu ?? ENGINE_ECU_ADDRESS) === ENGINE_ECU_ADDRESS)
    .map((def) => parseInt(def.code, 16));
}

/** SPEC 0062 RF4: catalog DIDs per gateway-routed unit ('714' → [0x2203, …]), the only DIDs probed there. */
export function unitCatalogDids(): Readonly<Record<string, readonly number[]>> {
  const byUnit: Record<string, number[]> = {};
  for (const def of probedDids()) {
    if (def.ecu === undefined || def.ecu === ENGINE_ECU_ADDRESS) continue;
    (byUnit[def.ecu] ??= []).push(parseInt(def.code, 16));
  }
  return byUnit;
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
  const precision = def.decimals > 1 ? { decimals: def.decimals } : {};
  if (def.decode.type === 'LINEAR') {
    return { name: def.name, type: 'LINEAR', scale: def.decode.scale, offset: def.decode.offset, ...precision, unit: def.unit, normalRange };
  }
  return {
    name: def.name,
    type: 'BYTES_LINEAR',
    bytes: def.decode.bytes,
    mul: def.decode.mul,
    div: def.decode.div,
    offset: def.decode.offset,
    ...precision,
    ...(def.decode.signed === true ? { signed: true } : {}),
    unit: def.unit,
    normalRange
  };
}
