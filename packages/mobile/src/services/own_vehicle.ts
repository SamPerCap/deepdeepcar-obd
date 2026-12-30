import type { ObdRequester } from '@/application/services/dtc_service';
import { readVin } from '@/application/services/vin_reader';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { loadOwnVehicleHash, saveOwnVehicleHash } from '@/services/own_vehicle_repository';
import { useDeviceStore } from '@/store/device_store';

/**
 * Tells the user's car from another one by its VIN, so another car's data is not stored as the own
 * car's (`car_data_guard.ts`). The first VIN read becomes the own car; «Es mi coche» corrects it.
 */

/** FNV-1a, 32 bits: tells two cars apart without keeping the VIN; it is not meant to be secret. */
function vinHash(vin: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < vin.length; i++) h = Math.imul(h ^ vin.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Hash of the connected car when it is another one; null = the own car, or it cannot be told (no VIN, database error). */
export async function identifyVehicle(requester: ObdRequester): Promise<string | null> {
  const vin = await readVin(requester);
  if (!vin) return null;
  const hash = vinHash(vin);
  try {
    const own = await loadOwnVehicleHash();
    if (own === null) await saveOwnVehicleHash(hash);
    const other = own !== null && own !== hash;
    logInfo('own_vehicle', 'vehicle identified', { first: own === null, other });
    return other ? hash : null;
  } catch (error) {
    logWarn('own_vehicle', 'vehicle not identified', errorMeta(error));
    return null;
  }
}

/** The user says the connected car is theirs: its data is stored from now on. Throws on a database error. */
export async function adoptCurrentVehicle(): Promise<void> {
  const { otherCarHash, setOtherCarHash } = useDeviceStore.getState();
  if (otherCarHash === null) return;
  await saveOwnVehicleHash(otherCarHash);
  setOtherCarHash(null);
}
