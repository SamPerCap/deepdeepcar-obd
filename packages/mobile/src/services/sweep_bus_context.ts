import type { BusContext } from '@/application/services/did_sweep_pacing';
import { SWEEP_LIVE_WINDOW_MS } from '@/config/did_sweep_ranges';
import { foregroundBusWithin } from '@/services/sensor_reader';
import { activeTripFastLag, isStudyTripActive } from '@/services/trip_service';

/**
 * SPEC 0071 RF4 — what else is using the bus right now: a logging trip (greedy: the sweep keeps its
 * share and watches the fast tier), another feature in the last few seconds (live poller, screens),
 * or nobody. SPEC 0083: during a study trip the sweep is paused.
 */
export function sweepBusContext(): BusContext {
  if (isStudyTripActive()) return { use: 'study', fastPeriodMs: null, fastLag: 0 };
  const trip = activeTripFastLag();
  if (trip) return { use: 'trip', fastPeriodMs: trip.periodMs, fastLag: trip.lag };
  return { use: foregroundBusWithin(SWEEP_LIVE_WINDOW_MS) ? 'live' : 'idle', fastPeriodMs: null, fastLag: 0 };
}
