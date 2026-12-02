import { create } from 'zustand';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { ConnectionProgress } from '@/lib/connection_stages';

export type ConnectionStatus = 'connected' | 'disconnected' | 'connecting';

/**
 * A device as discovered by BLEScanner.scan() (RF3: shown with name + RSSI).
 */
export interface ScannedDevice {
  id: string;
  address: string;
  /** Nombre anunciado; null cuando el dispositivo no anuncia ninguno (se muestra por dirección). */
  name: string | null;
  rssi: number;
  /** UUIDs de servicio anunciados (si el escaneo los expone): pista para detectar adaptadores OBD. */
  serviceUUIDs?: string[] | null;
  /** epoch ms de la última vez que se vio en el escaneo en curso (para descartar los que desaparecen). */
  lastSeenAt?: number;
}

export interface DeviceStoreState {
  connectionStatus: ConnectionStatus;
  connectedDeviceName: string | null;
  devices: ScannedDevice[];
  selectedDevice: ScannedDevice | null;
  isConnecting: boolean;
  /** Sesión UDS viva (connector+handler) tras conectar. null = desconectado / sin sesión. */
  activeSession: VgateStack | null;
  /** true si la sesión activa es la demo (replay) o el simulador, no un coche real (bloque C, U3). */
  offlineDemo: boolean;
  /** UI paso 5a: etapa de la última conexión (en curso, terminada o fallida). null = ninguna intentada. */
  connectionProgress: ConnectionProgress | null;
  setConnectionProgress: (progress: ConnectionProgress | null) => void;
  setOfflineDemo: (offline: boolean) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setConnectedDeviceName: (name: string | null) => void;
  addDevice: (device: ScannedDevice) => void;
  selectDevice: (device: ScannedDevice | null) => void;
  setConnecting: (isConnecting: boolean) => void;
  setActiveSession: (session: VgateStack | null) => void;
  clearDevices: () => void;
  /** Quita las entradas cuyo id no está en `keepIds` (poda de no vistos durante el escaneo). */
  retainDevices: (keepIds: readonly string[]) => void;
}

/**
 * Global device connection state, shared across screens (DevicesScreen,
 * useConnection). Scan results accumulate in `devices` (upsert por id: un
 * nuevo anuncio refresca RSSI/lastSeenAt) as BLEScanner emits them;
 * `selectedDevice` tracks the user's current pick. Es memoria de proceso: la
 * pantalla de Dispositivos llama a `clearDevices` al iniciar cada escaneo, si
 * no los resultados de un escaneo anterior (otro sitio) seguirían en la lista.
 */
export const useDeviceStore = create<DeviceStoreState>((set) => ({
  connectionStatus: 'disconnected',
  connectedDeviceName: null,
  devices: [],
  selectedDevice: null,
  isConnecting: false,
  activeSession: null,
  offlineDemo: false,
  connectionProgress: null,

  setConnectionProgress: (progress) => set({ connectionProgress: progress }),

  setOfflineDemo: (offline) => set({ offlineDemo: offline }),
  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setConnectedDeviceName: (name) => set({ connectedDeviceName: name }),
  setActiveSession: (session) => set({ activeSession: session }),

  addDevice: (device) =>
    set((state) => {
      const index = state.devices.findIndex((existing) => existing.id === device.id);
      if (index === -1) {
        return { devices: [...state.devices, device] };
      }
      const existing = state.devices[index];
      const merged: ScannedDevice = {
        ...existing,
        ...device,
        // un anuncio sin nombre/UUIDs (p. ej. scan response perdida) no borra lo ya visto
        name: device.name ?? existing.name,
        serviceUUIDs: device.serviceUUIDs ?? existing.serviceUUIDs
      };
      if (
        merged.rssi === existing.rssi &&
        merged.name === existing.name &&
        merged.lastSeenAt === existing.lastSeenAt &&
        merged.serviceUUIDs === existing.serviceUUIDs
      ) {
        return state;
      }
      const devices = [...state.devices];
      devices[index] = merged;
      return { devices };
    }),

  selectDevice: (device) => set({ selectedDevice: device }),

  setConnecting: (isConnecting) => set({ isConnecting }),

  clearDevices: () => set({ devices: [] }),

  retainDevices: (keepIds) =>
    set((state) => {
      const devices = state.devices.filter((device) => keepIds.includes(device.id));
      return devices.length === state.devices.length ? state : { devices };
    })
}));
