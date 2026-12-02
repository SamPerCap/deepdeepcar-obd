/**
 * Shared DTOs consumed by both backend and mobile.
 * ZERO business logic lives here — only type/shape definitions
 * (CLAUDE.md restriction: "ZERO código de lógica en shared").
 */

export type ISO8601 = string;

export interface DeviceReadingDTO {
  deviceId: string;
  sensorId: string;
  value: number;
  unit: string;
  timestamp: ISO8601;
}

export type SensorReadingStatus = 'OK' | 'OUT_OF_RANGE';

export interface SensorDTO {
  id: string;
  deviceId: string;
  did: string;
  name: string;
  unit: string;
}

export interface SensorReadingDTO {
  sensorId: string;
  value: number;
  unit: string;
  status: SensorReadingStatus;
  timestamp: ISO8601;
}

/**
 * HTTP response shape of GET /api/sensors/:id/readings (SPEC 0003).
 * Deliberately distinct from the legacy `SensorReadingDTO` above, which
 * that endpoint does not use. Single source of truth for both the backend
 * service return type and the mobile sensor_api client.
 */
export interface SensorReadingResponseDTO {
  did: string;
  value: number;
  unit: string;
  withinRange: boolean;
  range: [number, number];
  /**
   * SPEC 0033 (RF4): payload hex crudo (mayúsculas, sin separadores) para
   * códigos SUPPORTED sin entrada de catálogo. Presente SOLO en lecturas raw
   * (en ellas value = longitud del payload en bytes, unit = '', range = [0, 0]).
   */
  rawHex?: string;
}

export interface HealthStatusDTO {
  status: 'ok';
}

export type DeviceConnectionType = 'BLE' | 'Serial' | 'WiFi';

export interface CreateDeviceRequestDTO {
  address: string;
  name: string;
  type: DeviceConnectionType;
}

export interface DeviceDTO {
  id: string;
  address: string;
  name: string;
  status: 'connected' | 'disconnected';
  lastConnected: ISO8601 | null;
  isFavorite: boolean;
}
