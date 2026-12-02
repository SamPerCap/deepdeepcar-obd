/**
 * Real-three production wiring for the 3D viewer (SPEC 0016, §5.3).
 * The ONLY file that imports real three via bare specifiers — keeps
 * vehicle_3d.js pure-DI and headless-testable. Manual-verify only (not unit-tested).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { init } from './vehicle_3d.js';

/**
 * Wire real three.js into init() and mount into the slot. Manual-verify (no unit test).
 * @param {HTMLElement} slot
 * @returns {import('./vehicle_3d.js').Vehicle3dHandle}
 */
export function mountVehicle3d(slot) {
  return init(slot, {}, {
    three: THREE,
    rendererFactory: (cfg) => new THREE.WebGLRenderer({ antialias: cfg.antialias, alpha: cfg.alpha }),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    controlsFactory: (camera, dom) => new OrbitControls(camera, dom),
  });
}
