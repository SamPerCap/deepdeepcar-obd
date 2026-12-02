import { init, loadVehicleModel } from '../../public/js/views/vehicle_3d.js';

const makeDeps = () => {
  const rendererDispose = jest.fn();
  const domElement = document.createElement('canvas');
  const renderer = {
    domElement,
    setSize: jest.fn(),
    setPixelRatio: jest.fn(),
    render: jest.fn(),
    dispose: rendererDispose,
  };
  const three = {
    Scene: jest.fn(() => ({ add: jest.fn() })),
    PerspectiveCamera: jest.fn(() => ({
      aspect: 1,
      position: { set: jest.fn() },
      updateProjectionMatrix: jest.fn(),
    })),
    AmbientLight: jest.fn(() => ({})),
    DirectionalLight: jest.fn(() => ({ position: { set: jest.fn() } })),
    BoxGeometry: jest.fn(() => ({})),
    MeshStandardMaterial: jest.fn(() => ({})),
    Mesh: jest.fn(() => ({ rotation: { x: 0, y: 0, z: 0 } })),
  };
  const raf = jest.fn(() => 42);
  const caf = jest.fn();
  const addEventListener = jest.fn();
  const removeEventListener = jest.fn();
  return {
    three,
    rendererFactory: jest.fn(() => renderer),
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    addEventListener,
    removeEventListener,
    _renderer: renderer,
    _raf: raf,
    _caf: caf,
    _add: addEventListener,
    _remove: removeEventListener,
  };
};

const makeContainer = () => {
  const c = document.createElement('div');
  Object.defineProperty(c, 'clientWidth', { value: 640, configurable: true });
  Object.defineProperty(c, 'clientHeight', { value: 360, configurable: true });
  return c;
};

describe('init/dispose lifecycle (SPEC 0016, CA3)', () => {
  it('appends the renderer canvas into the container', () => {
    const deps = makeDeps();
    const container = makeContainer();

    init(container, {}, deps as unknown as any);

    expect(container.contains(deps._renderer.domElement)).toBe(true);
    expect(deps.rendererFactory).toHaveBeenCalledTimes(1);
  });

  it('starts the loop via injected requestAnimationFrame', () => {
    const deps = makeDeps();
    const container = makeContainer();

    init(container, {}, deps as unknown as any);

    expect(deps._raf).toHaveBeenCalled();
  });

  it('registers a window resize listener via injected addEventListener', () => {
    const deps = makeDeps();
    const container = makeContainer();

    init(container, {}, deps as unknown as any);

    expect(deps._add).toHaveBeenCalledWith(window, 'resize', expect.any(Function));
  });

  it('dispose cancels the pending animation frame with the last frame id', () => {
    const deps = makeDeps();
    const container = makeContainer();

    const handle = init(container, {}, deps as unknown as any);
    handle.dispose();

    expect(deps._caf).toHaveBeenCalledWith(42);
  });

  it('dispose calls renderer.dispose exactly once', () => {
    const deps = makeDeps();
    const container = makeContainer();

    const handle = init(container, {}, deps as unknown as any);
    handle.dispose();

    expect(deps._renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it('dispose removes the same resize listener it added', () => {
    const deps = makeDeps();
    const container = makeContainer();

    const handle = init(container, {}, deps as unknown as any);
    handle.dispose();

    const addedFn = deps._add.mock.calls[0][2];
    const removedFn = deps._remove.mock.calls[0][2];
    expect(removedFn).toBe(addedFn);
  });

  it('dispose detaches the canvas from the container', () => {
    const deps = makeDeps();
    const container = makeContainer();

    const handle = init(container, {}, deps as unknown as any);
    handle.dispose();

    expect(container.contains(deps._renderer.domElement)).toBe(false);
  });

  it('dispose is idempotent', () => {
    const deps = makeDeps();
    const container = makeContainer();

    const handle = init(container, {}, deps as unknown as any);
    handle.dispose();
    expect(() => handle.dispose()).not.toThrow();

    expect(deps._renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it('re-init after dispose does not leak module state (mount->unmount->mount)', () => {
    const deps1 = makeDeps();
    const container = makeContainer();

    const handle1 = init(container, {}, deps1 as unknown as any);
    handle1.dispose();

    const deps2 = makeDeps();
    const handle2 = init(container, {}, deps2 as unknown as any);
    handle2.dispose();

    expect(deps2._caf).toHaveBeenCalledWith(42);
    expect(deps2._renderer.dispose).toHaveBeenCalledTimes(1);
    expect(deps1._renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it('loadVehicleModel adds a placeholder mesh to the scene and returns it', () => {
    const deps = makeDeps();
    const scene = { add: jest.fn() };

    const mesh = loadVehicleModel(scene as unknown as any, deps as unknown as any);

    expect(scene.add).toHaveBeenCalledTimes(1);
    expect(typeof mesh.rotation.y).toBe('number');
    expect(deps.three.BoxGeometry).toHaveBeenCalledTimes(1);
    expect(deps.three.Mesh).toHaveBeenCalledTimes(1);
  });
});
