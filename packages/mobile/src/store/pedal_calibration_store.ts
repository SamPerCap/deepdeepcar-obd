import { create } from 'zustand';
import { EMPTY_PEDAL_CALIBRATION, observePedal, type PedalRef } from '@/lib/pedal_travel';
import { guestReason } from '@/services/car_data_guard';
import { loadPedalCalibrations, savePedalCalibrations, type PedalCalibrations } from '@/services/pedal_calibration_repository';

/**
 * SPEC 0059 RF3: pedal calibration of the app's single vehicle, shared by every place that shows
 * «Pisado» (widget, Sensores detail card). Learns from live readings; write-through to app_meta,
 * only when an extreme actually widens (a steady pedal writes nothing).
 */
export interface PedalCalibrationState {
  vehicleId: string;
  calibrations: PedalCalibrations;
  hydrated: boolean;
  hydrate: (vehicleId: string) => Promise<void>;
  observe: (ref: PedalRef, rawPercent: number) => void;
}

let hydrating: Promise<void> | null = null;

export const usePedalCalibration = create<PedalCalibrationState>((set, get) => ({
  vehicleId: '',
  calibrations: {},
  hydrated: false,
  hydrate: (vehicleId) => {
    if (get().hydrated && get().vehicleId === vehicleId) return Promise.resolve();
    hydrating ??= loadPedalCalibrations(vehicleId)
      .then((stored) => {
        // Readings observed before the load finished are folded into what was stored.
        const memory = get().calibrations;
        const merged: PedalCalibrations = { ...stored };
        for (const [ref, cal] of Object.entries(memory) as Array<[PedalRef, NonNullable<PedalCalibrations[PedalRef]>]>) {
          let next = merged[ref] ?? EMPTY_PEDAL_CALIBRATION;
          if (cal.minSeen !== null) next = observePedal(next, cal.minSeen);
          if (cal.maxSeen !== null) next = observePedal(next, cal.maxSeen);
          merged[ref] = next;
        }
        set({ vehicleId, calibrations: merged, hydrated: true });
        if (Object.keys(memory).length > 0) void savePedalCalibrations(vehicleId, merged);
      })
      .finally(() => {
        hydrating = null;
      });
    return hydrating;
  },
  observe: (ref, rawPercent) => {
    if (guestReason() !== null) return; // it would be saved with the own car's next extreme
    const current = get().calibrations[ref] ?? EMPTY_PEDAL_CALIBRATION;
    const next = observePedal(current, rawPercent);
    if (next === current) return;
    const calibrations = { ...get().calibrations, [ref]: next };
    set({ calibrations });
    // Before hydration only memory changes: saving now would overwrite the stored extremes.
    if (get().hydrated) void savePedalCalibrations(get().vehicleId, calibrations);
  }
}));
