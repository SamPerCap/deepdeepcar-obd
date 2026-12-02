import { BleManager } from 'react-native-ble-plx';

/**
 * Audit 2026-11-29 C3 - a single BleManager for the whole app (scanner and
 * connections). react-native-ble-plx advises against creating more than one: each
 * instance registers its own native client and disconnect events are
 * split between them. Created lazily and never destroyed (lives as long as the app).
 */
let shared: BleManager | null = null;

export function getSharedBleManager(): BleManager {
  if (!shared) shared = new BleManager();
  return shared;
}

/** Tests only: forgets the instance so the next get creates another. */
export function resetSharedBleManagerForTests(): void {
  shared = null;
}
