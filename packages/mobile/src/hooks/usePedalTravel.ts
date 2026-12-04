import { useEffect } from 'react';
import { EMPTY_PEDAL_CALIBRATION, isPedalRef, pedalTravelText } from '@/lib/pedal_travel';
import { usePedalCalibration } from '@/store/pedal_calibration_store';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';

/**
 * SPEC 0059 RF3: «Pisado: N %» for a pedal ref (PID 49, fallback 4A) with a live raw value;
 * null for any other ref or without a value. Each reading also teaches the calibration.
 */
export function usePedalTravel(ref: string, rawPercent: number | null | undefined): string | null {
  const pedal = isPedalRef(ref) ? ref : null;
  const calibration = usePedalCalibration((s) => (pedal ? s.calibrations[pedal] : undefined));
  const hydrate = usePedalCalibration((s) => s.hydrate);
  const observe = usePedalCalibration((s) => s.observe);

  useEffect(() => {
    if (pedal) void hydrate(LOCAL_VEHICLE_ID);
  }, [pedal, hydrate]);

  useEffect(() => {
    if (pedal && typeof rawPercent === 'number') observe(pedal, rawPercent);
  }, [pedal, rawPercent, observe]);

  if (!pedal || typeof rawPercent !== 'number' || !Number.isFinite(rawPercent)) return null;
  return pedalTravelText(rawPercent, calibration ?? EMPTY_PEDAL_CALIBRATION);
}
