import { activeRoute, createRouteChangeDetector } from './nav_log';

describe('activeRoute (SPEC 0064 RF6)', () => {
  it('returns the leaf route of nested navigators with scalar params only (max 3)', () => {
    const state = {
      index: 1,
      routes: [
        { name: 'Home' },
        {
          name: 'Tabs',
          state: {
            index: 0,
            routes: [
              { name: 'Explorer', params: { filter: 'locked', a: 1, b: true, c: 'x', obj: { x: 1 } } }
            ]
          }
        }
      ]
    };
    expect(activeRoute(state)).toEqual({ route: 'Explorer', params: { filter: 'locked', a: 1, b: true } });
  });

  it('no params → no params key; undefined state → null', () => {
    expect(activeRoute({ index: 0, routes: [{ name: 'Home' }] })).toEqual({ route: 'Home' });
    expect(activeRoute(undefined)).toBeNull();
  });
});

describe('createRouteChangeDetector', () => {
  it('yields only route changes', () => {
    const next = createRouteChangeDetector();
    const home = { index: 0, routes: [{ name: 'Home' }] };
    expect(next(home)).toEqual({ route: 'Home' });
    expect(next(home)).toBeNull();
    expect(next({ index: 0, routes: [{ name: 'Logs' }] })).toEqual({ route: 'Logs' });
    expect(next(undefined)).toBeNull();
  });
});
