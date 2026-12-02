/**
 * Static mirror of packages/backend/src/infrastructure/odx_formulas.json (3 sensors).
 * DRIFT RISK: hand-maintained copy; if the backend catalog changes, update here.
 * (SPEC 0015 reuses this module.)
 */

/**
 * @typedef {Object} CatalogEntry
 * @property {string} did
 * @property {string} name
 * @property {string} unit
 * @property {'LINEAR'|'BITFIELD'} kind
 */

/** @type {ReadonlyArray<CatalogEntry>} */
export const SENSOR_CATALOG = [
  { did: 'IDE00193', name: 'Presión Refrigerante HVAC', unit: 'bar', kind: 'LINEAR' },
  { did: 'IDE00201', name: 'Corriente N280 Compresor', unit: 'mA', kind: 'LINEAR' },
  { did: 'IDE00202', name: 'Estado Activación Compresor', unit: 'boolean', kind: 'BITFIELD' },
];

/**
 * Look up a catalog entry by DID.
 * @param {string} did
 * @returns {CatalogEntry|undefined}
 */
export function getSensor(did) {
  return SENSOR_CATALOG.find((s) => s.did === did);
}
