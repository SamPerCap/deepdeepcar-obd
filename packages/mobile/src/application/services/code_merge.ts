import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';

/** Higher = more informative. A fresh result only replaces a stored one of equal or lower priority. */
export const STATUS_PRIORITY: Readonly<Record<CodeStatus, number>> = {
  SUPPORTED: 4,
  LOCKED: 3,
  NEGATIVE: 2,
  NOT_SUPPORTED: 1,
  INCONCLUSIVE: 0
};

/**
 * Conservative merge by identity (`kind:ecu:id`): never downgrades (a SUPPORTED code
 * stays SUPPORTED if a later probe times out). Shared by discovery and the
 * extended-session retry (SPEC 0057). Order: previous codes first, then new ones.
 */
export function mergeCodes(previous: readonly DiscoveredCode[], fresh: readonly DiscoveredCode[]): DiscoveredCode[] {
  const map = new Map<string, DiscoveredCode>();
  for (const code of previous) map.set(code.identityKey(), code);
  for (const code of fresh) {
    const existing = map.get(code.identityKey());
    const wins = !existing || STATUS_PRIORITY[code.status] >= STATUS_PRIORITY[existing.status];
    map.set(code.identityKey(), wins ? code : existing);
  }
  return [...map.values()];
}
