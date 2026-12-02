/**
 * Three.js viewer lifecycle (SPEC 0016, CA3). Pure-DI: all IO injected via
 * `deps` so jsdom tests never touch real WebGL. Mirrors the chart.js DI pattern.
 * NEVER imports real three — only sees injected `deps`.
 */

import { sceneConfig } from '../vehicle_3d_config.js';

/**
 * Minimal three.js surface consumed by init(). Injected so jsdom tests never
 * touch real WebGL. Shapes below are the ONLY members the module may use.
 * @typedef {Object} ThreeLike
 * @property {new (fov:number, aspect:number, near:number, far:number) => any} PerspectiveCamera
 * @property {new () => { add:(o:any)=>void }} Scene
 * @property {new (color?:number, intensity?:number) => any} AmbientLight
 * @property {new (color?:number, intensity?:number) => { position: { set:(x:number,y:number,z:number)=>void } }} DirectionalLight
 * @property {new (w:number, h:number, d:number) => any} BoxGeometry
 * @property {new (params:any) => any} MeshStandardMaterial
 * @property {new (geo:any, mat:any) => { rotation: { x:number, y:number, z:number } }} Mesh
 */

/**
 * @typedef {Object} RendererLike
 * @property {HTMLElement} domElement
 * @property {(w:number, h:number) => void} setSize
 * @property {(r:number) => void} setPixelRatio
 * @property {(scene:any, camera:any) => void} render
 * @property {() => void} dispose
 */

/**
 * Renderer factory — returns an object with the members init/dispose use.
 * @callback RendererFactory
 * @param {import('../vehicle_3d_config.js').RendererConfig} cfg
 * @returns {RendererLike}
 */

/**
 * Optional OrbitControls factory (D3). Omitted in unit tests.
 * @callback ControlsFactory
 * @param {any} camera
 * @param {HTMLElement} domElement
 * @returns {{ enableDamping:boolean, autoRotate:boolean, autoRotateSpeed:number, update:()=>void, dispose:()=>void }}
 */

/**
 * @typedef {Object} Vehicle3dDeps
 * @property {ThreeLike} three
 * @property {RendererFactory} rendererFactory
 * @property {(cb:FrameRequestCallback)=>number} requestAnimationFrame
 * @property {(id:number)=>void} cancelAnimationFrame
 * @property {ControlsFactory} [controlsFactory] - optional; skipped if absent.
 * @property {(target:EventTarget, ev:string, fn:Function)=>void} [addEventListener] - defaults to window.addEventListener.bind(window)
 * @property {(target:EventTarget, ev:string, fn:Function)=>void} [removeEventListener] - defaults to window.removeEventListener.bind(window)
 */

/**
 * @typedef {Object} Vehicle3dOptions
 * @property {number} [width]  - override container width (else container.clientWidth || 1).
 * @property {number} [height] - override container height (else container.clientHeight || 1).
 */

/**
 * @typedef {Object} Vehicle3dHandle
 * @property {() => void} dispose - stop loop, remove listeners, free renderer. Idempotent.
 * @property {RendererLike} renderer - exposed for tests/manual inspection.
 * @property {any} scene
 */

/** Fixed per-frame step (seconds) for the idle auto-rotate fallback. */
const FRAME_STEP = 0.016;

/**
 * Resolve effective width/height from opts (override) or the container.
 * @param {HTMLElement} container
 * @param {Vehicle3dOptions} opts
 * @returns {{ width: number, height: number }}
 */
function resolveDims(container, opts) {
  const width = opts.width ?? (container.clientWidth || 1);
  const height = opts.height ?? (container.clientHeight || 1);
  return { width, height };
}

/**
 * Set camera world position from the config triple.
 * @param {{ position: { set:(x:number,y:number,z:number)=>void } }} camera
 * @param {[number, number, number]} pos
 * @returns {void}
 */
function setCameraPosition(camera, pos) {
  camera.position.set(pos[0], pos[1], pos[2]);
}

/**
 * Build lights from config and add each to the scene (in order).
 * @param {{ add:(o:any)=>void }} scene
 * @param {ThreeLike} three
 * @param {import('../vehicle_3d_config.js').LightConfig[]} lights
 * @returns {void}
 */
function addLights(scene, three, lights) {
  for (const light of lights) {
    if (light.type === 'ambient') {
      scene.add(new three.AmbientLight(light.color, light.intensity));
    } else {
      const dir = new three.DirectionalLight(light.color, light.intensity);
      const p = light.position || [0, 0, 0];
      dir.position.set(p[0], p[1], p[2]);
      scene.add(dir);
    }
  }
}

/**
 * OCP SEAM: create the vehicle mesh, add it to the scene, and return it.
 * NOW: a placeholder primitive (BoxGeometry + MeshStandardMaterial).
 * LATER: swap the body to `new deps.three.GLTFLoader().load(url, onLoad)` and
 *        add the loaded gltf.scene — signature unchanged, no other edits (RF6/OCP).
 * @param {{ add:(o:any)=>void }} scene
 * @param {Vehicle3dDeps} deps - provides `three` (BoxGeometry/MeshStandardMaterial/Mesh).
 * @returns {{ rotation: { x:number, y:number, z:number } }} the mesh (rotated by the loop).
 */
export function loadVehicleModel(scene, deps) {
  const geo = new deps.three.BoxGeometry(2, 0.6, 1);
  const mat = new deps.three.MeshStandardMaterial({ color: 0x2a6df4, roughness: 0.5, metalness: 0.1 });
  const mesh = new deps.three.Mesh(geo, mat);
  scene.add(mesh);
  return mesh;
}

/**
 * Free a mesh's geometry and material(s) so repeated mount/dispose cycles do
 * not leak GPU resources. Lives at the render seam so the deferred GLB swap can
 * extend it (OCP). Fake-safe: a no-op when geometry/material are absent (jsdom).
 * @param {any} mesh
 * @returns {void}
 */
function disposeMesh(mesh) {
  mesh?.geometry?.dispose?.();
  const mat = mesh?.material;
  if (Array.isArray(mat)) mat.forEach((m) => m?.dispose?.());
  else mat?.dispose?.();
}

/**
 * Recompute size/aspect from the container and push to renderer+camera.
 * jsdom has NO ResizeObserver — we listen on window 'resize' (injected) instead.
 * @param {HTMLElement} container
 * @param {RendererLike} renderer
 * @param {any} camera - must expose { aspect:number, updateProjectionMatrix:()=>void }
 * @param {Vehicle3dOptions} opts
 * @returns {void}
 */
function resizeTo(container, renderer, camera, opts) {
  const { width, height } = resolveDims(container, opts);
  renderer.setSize(width, height);
  camera.aspect = height === 0 ? 1 : width / height;
  camera.updateProjectionMatrix();
}

/**
 * Create OrbitControls from the factory (if any) and apply idle config.
 * @param {Vehicle3dDeps} deps
 * @param {any} camera
 * @param {HTMLElement} domElement
 * @param {number} autoRotateSpeed
 * @returns {{ update:()=>void, dispose:()=>void }|null}
 */
function makeControls(deps, camera, domElement, autoRotateSpeed) {
  if (!deps.controlsFactory) return null;
  const controls = deps.controlsFactory(camera, domElement);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = autoRotateSpeed;
  return controls;
}

/**
 * Mount a three.js viewer into `container` and start the render/auto-rotate loop.
 * IO/side-effecting; all IO is injected via `deps` so it is unit-testable
 * without real WebGL. Returns a handle exposing dispose().
 * @param {HTMLElement} container - the #vehicle-3d-slot element.
 * @param {Vehicle3dOptions} [opts]
 * @param {Vehicle3dDeps} deps - REQUIRED in tests; production wiring passes real three/renderer/raf.
 * @returns {Vehicle3dHandle}
 */
export function init(container, opts = {}, deps) {
  const { width, height } = resolveDims(container, opts);
  const cfg = sceneConfig({ width, height });

  const renderer = deps.rendererFactory(cfg.renderer);
  renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, cfg.renderer.pixelRatioCap));
  renderer.setSize(width, height);
  container.appendChild(renderer.domElement);

  const scene = new deps.three.Scene();
  const camera = new deps.three.PerspectiveCamera(
    cfg.camera.fov, cfg.camera.aspect, cfg.camera.near, cfg.camera.far,
  );
  setCameraPosition(camera, cfg.camera.position);
  addLights(scene, deps.three, cfg.lights);

  const mesh = loadVehicleModel(scene, deps);
  const controls = makeControls(deps, camera, renderer.domElement, cfg.autoRotateSpeed);

  let frameId = 0;
  function frame() {
    frameId = deps.requestAnimationFrame(frame);
    mesh.rotation.y += cfg.autoRotateSpeed * FRAME_STEP;
    if (controls) controls.update();
    renderer.render(scene, camera);
  }
  frameId = deps.requestAnimationFrame(frame);

  const onResize = () => resizeTo(container, renderer, camera, opts);
  const addL = deps.addEventListener || window.addEventListener.bind(window);
  const removeL = deps.removeEventListener || window.removeEventListener.bind(window);
  addL(window, 'resize', onResize);

  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    deps.cancelAnimationFrame(frameId);
    removeL(window, 'resize', onResize);
    if (controls) controls.dispose();
    disposeMesh(mesh);
    renderer.dispose();
    if (renderer.domElement && renderer.domElement.parentNode) {
      renderer.domElement.parentNode.removeChild(renderer.domElement);
    }
  }

  return { dispose, renderer, scene };
}
