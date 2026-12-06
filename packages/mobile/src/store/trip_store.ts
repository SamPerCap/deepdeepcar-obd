import { create } from 'zustand';
import type { TripStatus } from '@/services/trip_logger';

/** SPEC 0069 — what the UI shows of the trip logger (the logger itself lives in services/trip_service.ts). */
interface TripStoreState {
  readonly status: TripStatus | null;
  /** Most recent stored trip (for «Exportar viaje»); null = none yet / not loaded. */
  readonly lastTripId: number | null;
  /** Auto-stop period in minutes (app_meta `trip_idle_stop_min`). */
  readonly idleStopMin: number;
  setStatus: (status: TripStatus) => void;
  setLastTripId: (id: number | null) => void;
  setIdleStopMin: (min: number) => void;
}

export const useTripStore = create<TripStoreState>((set) => ({
  status: null,
  lastTripId: null,
  idleStopMin: 5,
  setStatus: (status) => set(status.tripId !== null ? { status, lastTripId: status.tripId } : { status }),
  setLastTripId: (lastTripId) => set({ lastTripId }),
  setIdleStopMin: (idleStopMin) => set({ idleStopMin })
}));

/** True while a trip is being logged. */
export const useTripActive = (): boolean => useTripStore((s) => s.status?.active === true);
