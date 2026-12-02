/**
 * Static vehicle info: single source of truth for the home card, the
 * hero widget, and the 0016 3D model. Zero imports.
 */

/**
 * @typedef {Object} VehicleInfo
 * @property {string} make      - manufacturer
 * @property {string} model     - model
 * @property {string} platform  - vehicle platform
 */

/** @type {VehicleInfo} */
export const VEHICLE_INFO = Object.freeze({ make: 'Seat', model: 'Ibiza 6F', platform: 'MQB A0' });
