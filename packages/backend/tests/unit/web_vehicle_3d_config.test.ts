import { sceneConfig } from '../../public/js/vehicle_3d_config.js';

describe('sceneConfig (SPEC 0016, CA2)', () => {
  it('computes aspect as width/height', () => {
    expect(sceneConfig({ width: 800, height: 400 }).camera.aspect).toBe(2);
  });

  it('guards aspect to 1 when height is 0', () => {
    expect(sceneConfig({ width: 300, height: 0 }).camera.aspect).toBe(1);
  });

  it('exposes camera fov/near/far/position constants', () => {
    const { camera } = sceneConfig({ width: 800, height: 400 });

    expect(camera.fov).toBe(45);
    expect(camera.near).toBe(0.1);
    expect(camera.far).toBe(100);
    expect(camera.position).toEqual([3, 2, 4]);
  });

  it('defines exactly two lights: ambient then directional', () => {
    const { lights } = sceneConfig({ width: 800, height: 400 });

    expect(lights.length).toBe(2);
    expect(lights[0].type).toBe('ambient');
    expect(lights[1].type).toBe('directional');
  });

  it('ambient light has no position and directional light is positioned', () => {
    const { lights } = sceneConfig({ width: 800, height: 400 });

    expect('position' in lights[0]).toBe(false);
    expect(lights[1].position).toEqual([5, 10, 7]);
  });

  it('echoes renderer width/height and sets antialias/alpha/pixelRatioCap', () => {
    const { renderer } = sceneConfig({ width: 800, height: 400 });

    expect(renderer.width).toBe(800);
    expect(renderer.height).toBe(400);
    expect(renderer.antialias).toBe(true);
    expect(renderer.alpha).toBe(true);
    expect(renderer.pixelRatioCap).toBe(2);
  });

  it('exposes autoRotateSpeed 0.5', () => {
    expect(sceneConfig({ width: 800, height: 400 }).autoRotateSpeed).toBe(0.5);
  });
});
