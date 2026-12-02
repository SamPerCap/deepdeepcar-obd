import { BleManager } from 'react-native-ble-plx';

/**
 * Auditoría 2026-11-29 C3 — un único BleManager para toda la app (escáner y
 * conexiones). react-native-ble-plx desaconseja instanciar más de uno: cada
 * instancia registra su propio cliente nativo y los eventos de desconexión se
 * reparten. Se crea perezosamente y nunca se destruye (vive lo que la app).
 */
let shared: BleManager | null = null;

export function getSharedBleManager(): BleManager {
  if (!shared) shared = new BleManager();
  return shared;
}

/** Solo tests: olvida la instancia para que el siguiente get cree otra. */
export function resetSharedBleManagerForTests(): void {
  shared = null;
}
