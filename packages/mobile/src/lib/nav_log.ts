/** Minimal shape of a React Navigation state (avoids importing the library into lib/). */
export interface NavStateLike {
  index?: number;
  routes: ReadonlyArray<{ name: string; params?: object; state?: NavStateLike }>;
}

export interface ActiveRoute {
  route: string;
  params?: Record<string, string | number | boolean>;
}

const MAX_PARAMS = 3;

/** SPEC 0064 RF6 — pure: the focused leaf route with up to 3 scalar params (objects are dropped). */
export function activeRoute(state: NavStateLike | undefined): ActiveRoute | null {
  let current = state;
  let leaf: NavStateLike['routes'][number] | undefined;
  while (current && current.routes.length > 0) {
    leaf = current.routes[current.index ?? current.routes.length - 1];
    current = leaf?.state;
  }
  if (!leaf) return null;
  const scalar = Object.entries(leaf.params ?? {})
    .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
    .slice(0, MAX_PARAMS) as Array<[string, string | number | boolean]>;
  return scalar.length > 0 ? { route: leaf.name, params: Object.fromEntries(scalar) } : { route: leaf.name };
}

/** Returns a function that yields the active route only when it changed since the previous call. */
export function createRouteChangeDetector(): (state: NavStateLike | undefined) => ActiveRoute | null {
  let previous = '';
  return (state) => {
    const current = activeRoute(state);
    const key = JSON.stringify(current);
    if (!current || key === previous) return null;
    previous = key;
    return current;
  };
}
