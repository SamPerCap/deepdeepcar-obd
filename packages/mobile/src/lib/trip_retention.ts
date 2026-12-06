/**
 * SPEC 0069 RF4 — which stored trips to delete: keep the `keep` most recent and at most `maxBytes`
 * of chunk payload, dropping the oldest first; the active trip is never deleted. Pure; the call-site is
 * `services/trip_logger.ts:startTrip` (§36).
 */
export const MAX_TRIPS = 10;
export const MAX_TRIP_BYTES = 40 * 1024 * 1024;

export interface StoredTripSize {
  readonly id: number;
  readonly startedAt: number;
  readonly bytes: number;
}

export function planTripPurge(
  trips: readonly StoredTripSize[],
  options: { keep?: number; maxBytes?: number; activeId?: number | null } = {}
): number[] {
  const keep = options.keep ?? MAX_TRIPS;
  const maxBytes = options.maxBytes ?? MAX_TRIP_BYTES;
  const newestFirst = [...trips].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id);
  const purge: number[] = [];
  let kept = 0;
  let bytes = 0;
  for (const t of newestFirst) {
    const active = t.id === options.activeId;
    if (active || (kept < keep && bytes + t.bytes <= maxBytes)) {
      kept++;
      bytes += t.bytes;
    } else {
      purge.push(t.id);
    }
  }
  return purge;
}
