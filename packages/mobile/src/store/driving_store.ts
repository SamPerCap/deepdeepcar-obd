import { create } from 'zustand';
import { nextDrivingState } from '@/lib/driving_mode';

/**
 * Auditoría P1-17 — estado «en marcha». Lo alimenta el monitor de alertas con
 * la velocidad (PID 0D) en cada tick; se reinicia al desconectar.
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

/** true si el coche va en marcha; las pantallas lo usan para limitar la interacción. */
export const useDrivingMode = (): boolean => useDrivingStore((s) => s.driving);
