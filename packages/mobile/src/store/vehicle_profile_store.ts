import { create } from 'zustand';
import {
  DEFAULT_VOLTAGE_PROFILE_ID,
  VOLTAGE_PROFILES,
  type VoltageProfile,
  type VoltageProfileId
} from '@/core/constants/voltage_profiles';
import { getStoredVoltageProfileId, storeVoltageProfileId } from '@/services/vehicle_profile_repository';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';

/** Audit P1-5 — current voltage profile (Settings > Advanced options). A DB failure leaves the default. */
interface VehicleProfileState {
  readonly voltageProfileId: VoltageProfileId;
  setVoltageProfile: (id: VoltageProfileId) => Promise<void>;
  hydrate: () => Promise<void>;
}

export const useVehicleProfileStore = create<VehicleProfileState>((set) => ({
  voltageProfileId: DEFAULT_VOLTAGE_PROFILE_ID,
  setVoltageProfile: async (id) => {
    set({ voltageProfileId: id });
    try {
      await storeVoltageProfileId(id);
    } catch (error) {
      logWarn('vehicle_profile', 'could not persist voltage profile', errorMeta(error));
    }
  },
  hydrate: async () => {
    try {
      const stored = await getStoredVoltageProfileId();
      if (stored) set({ voltageProfileId: stored });
    } catch (error) {
      logWarn('vehicle_profile', 'could not load voltage profile', errorMeta(error));
    }
  }
}));

/** Current profile outside React (use cases, alert monitor). */
export function currentVoltageProfile(): VoltageProfile {
  return VOLTAGE_PROFILES[useVehicleProfileStore.getState().voltageProfileId];
}
