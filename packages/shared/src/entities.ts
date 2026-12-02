/**
 * Shared plain-data type exports mirroring domain entity shapes,
 * for use in HTTP payloads (mobile <-> backend). No behavior here —
 * only structural types (Clean Architecture: shared has zero logic).
 */

export type DeviceStatus = 'connected' | 'disconnected';

export interface DeviceEntityShape {
  id: string;
  name: string;
  address: string;
  status: DeviceStatus;
  lastConnected: string | null;
}

export interface SensorEntityShape {
  id: string;
  deviceId: string;
  did: string;
  name: string;
  unit: string;
}
