import { isOfflineAddress } from '@/config/offline_address';
import { useDeviceStore } from '@/store/device_store';

/** Why what is being read does not belong to the user's car. */
export type GuestReason = 'demo' | 'other_car';

/**
 * Everything stored about «the car» has a single owner (`config/vehicle.ts`), so every repository that
 * writes it asks here first; null = store it. The live session decides; without one, the last connection.
 */
export function guestReason(): GuestReason | null {
  const { activeSession, offlineDemo, otherCarHash } = useDeviceStore.getState();
  const address = activeSession?.address;
  if (address !== undefined ? isOfflineAddress(address) : offlineDemo) return 'demo';
  return otherCarHash ? 'other_car' : null;
}

/** Spanish text for actions whose only purpose is to store car data. */
export const GUEST_MESSAGE: Readonly<Record<GuestReason, string>> = {
  demo: 'En modo demo no se guardan datos. Conecta tu coche.',
  other_car: 'Este no es tu coche, así que no se guardan sus datos.'
};
