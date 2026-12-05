import { create } from 'zustand';
import { isDrivingRestricted, nextDrivingState } from '@/lib/driving_mode';
import { useCopilotMode } from '@/store/copilot_store';

/**
 * Audit P1-17 — «driving» state. Fed by the alert monitor with
 * the speed (PID 0D) on every tick; reset on disconnect.
 */
interface DrivingState {
  readonly driving: boolean;
  readonly speedKmh: number | null;
  updateSpeed: (speedKmh: number | null) => void;
  reset: () => void;
}

export const useDrivingStore = create<DrivingState>((set) => ({
  driving: false,
  speedKmh: null,
  updateSpeed: (speedKmh) => set((s) => ({ speedKmh, driving: nextDrivingState(s.driving, speedKmh) })),
  reset: () => set({ driving: false, speedKmh: null })
}));

/** true if the car is driving; screens use it to limit interaction. */
export const useDrivingMode = (): boolean => useDrivingStore((s) => s.driving);

/**
 * SPEC 0060 — true when a driving restriction applies: the car is moving and co-pilot
 * mode is off. Screens gate reads, discovery, text fields and lists with this.
 */
export const useDrivingRestricted = (): boolean => isDrivingRestricted(useDrivingMode(), useCopilotMode());
