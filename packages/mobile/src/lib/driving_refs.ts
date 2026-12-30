/**
 * P1-17 / SPEC 0073 — which sensors the driving view shows: the pinned ones (large, then small) the car really
 * has (identified), else the first identified sensors; at most `n`.
 */
export function drivingRefs(pinned: readonly string[], identifiedRefs: readonly string[], n: number): string[] {
  const known = new Set(identifiedRefs);
  const pinnedKnown = pinned.filter((r) => known.has(r));
  return (pinnedKnown.length > 0 ? pinnedKnown : [...identifiedRefs]).slice(0, n);
}
