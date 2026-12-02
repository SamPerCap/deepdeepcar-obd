/**
 * Pure scene configuration for the 3D vehicle viewer (SPEC 0016, CA2).
 * No three.js, no DOM — deterministic: same input → identical output.
 */

/**
 * @typedef {Object} CameraConfig
 * @property {number} fov      - vertical field of view in degrees.
 * @property {number} aspect   - width / height (or 1 when height === 0).
 * @property {number} near
 * @property {number} far
 * @property {[number, number, number]} position - [x, y, z] world position.
 */

/**
 * @typedef {Object} LightConfig
 * @property {'ambient'|'directional'} type
 * @property {number} intensity
 * @property {[number, number, number]} [position] - required for 'directional', omitted for 'ambient'.
 * @property {number} color - hex color (e.g. 0xffffff).
 */

/**
 * @typedef {Object} RendererConfig
 * @property {number} width
 * @property {number} height
 * @property {boolean} antialias
 * @property {boolean} alpha - transparent background so slot CSS shows through.
 * @property {number} pixelRatioCap - max devicePixelRatio to apply.
 */

/**
 * @typedef {Object} SceneConfig
 * @property {CameraConfig} camera
 * @property {LightConfig[]} lights
 * @property {RendererConfig} renderer
 * @property {number} autoRotateSpeed - radians/sec applied to the mesh when idle.
 * @property {number} background - scene clear color hex (unused when alpha true, kept for completeness).
 */

/**
 * Build a pure scene configuration from container pixel dimensions.
 * No three.js, no DOM. Deterministic — same input → identical output.
 * @param {{ width: number, height: number }} size - container dimensions in CSS px.
 * @returns {SceneConfig}
 */
export function sceneConfig(size) {
  const { width, height } = size;
  return {
    camera: {
      fov: 45,
      aspect: height === 0 ? 1 : width / height,
      near: 0.1,
      far: 100,
      position: [3, 2, 4],
    },
    lights: [
      { type: 'ambient', color: 0xffffff, intensity: 0.6 },
      { type: 'directional', color: 0xffffff, intensity: 0.8, position: [5, 10, 7] },
    ],
    renderer: {
      width,
      height,
      antialias: true,
      alpha: true,
      pixelRatioCap: 2,
    },
    autoRotateSpeed: 0.5,
    background: 0x000000,
  };
}
