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
  /** Advertised name; null when the device advertises none (shown by address). */
  name: string | null;
  rssi: number;
  /** Advertised service UUIDs (if the scan exposes them): hint to detect OBD adapters. */
  serviceUUIDs?: string[] | null;
  /** epoch ms of the last time it was seen in the current scan (to discard those that disappear). */
  lastSeenAt?: number;
}

export interface DeviceStoreState {
  connectionStatus: ConnectionStatus;
  connectedDeviceName: string | null;
  devices: ScannedDevice[];
  selectedDevice: ScannedDevice | null;
  isConnecting: boolean;
  /** Live UDS session (connector+handler) after connecting. null = disconnected / no session. */
  activeSession: VgateStack | null;
  /** true if the active session is the demo (replay) or the simulator, not a real car (block C, U3). */
  offlineDemo: boolean;
  /** UI step 5a: stage of the last connection (in progress, finished or failed). null = none attempted. */
  connectionProgress: ConnectionProgress | null;
  /** The adapter is linked but the ECU stopped answering codes it answered before (ignition off). Reset per session. */
  ecuSilent: boolean;
  /** The supervisor is retrying a dropped link (status «connecting», but the user may still act). */
  reconnecting: boolean;
  setReconnecting: (reconnecting: boolean) => void;
  /** Hash of the connected car's VIN when it is not the user's own car (`services/own_vehicle.ts`); null = own car. */
  otherCarHash: string | null;
  setOtherCarHash: (hash: string | null) => void;
  setEcuSilent: (silent: boolean) => void;
  setConnectionProgress: (progress: ConnectionProgress | null) => void;
  setOfflineDemo: (offline: boolean) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setConnectedDeviceName: (name: string | null) => void;
  addDevice: (device: ScannedDevice) => void;
  selectDevice: (device: ScannedDevice | null) => void;
  setConnecting: (isConnecting: boolean) => void;
  setActiveSession: (session: VgateStack | null) => void;
  clearDevices: () => void;
  /** Removes the entries whose id is not in `keepIds` (pruning of unseen ones during the scan). */
  retainDevices: (keepIds: readonly string[]) => void;
}

/**
 * Global device connection state, shared across screens (DevicesScreen,
 * useConnection). Scan results accumulate in `devices` (upsert by id: a
 * new advertisement refreshes RSSI/lastSeenAt) as BLEScanner emits them;
 * `selectedDevice` tracks the user's current pick. In-process memory: the
 * Devices screen calls `clearDevices` when starting each scan, otherwise
 * the results of an earlier scan (another place) would remain in the list.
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
  ecuSilent: false,
  reconnecting: false,
  otherCarHash: null,

  setReconnecting: (reconnecting) => set({ reconnecting }),
  setOtherCarHash: (hash) => set({ otherCarHash: hash }),
  setEcuSilent: (silent) => set({ ecuSilent: silent }),
  setConnectionProgress: (progress) => set({ connectionProgress: progress }),

  setOfflineDemo: (offline) => set({ offlineDemo: offline }),
  setConnectionStatus: (status) => set({ connectionStatus: status }),
  setConnectedDeviceName: (name) => set({ connectedDeviceName: name }),
  setActiveSession: (session) => set({ activeSession: session, ecuSilent: false }),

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
        // an advertisement without name/UUIDs (e.g. lost scan response) does not erase what was already seen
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

/** A connection the user or the app started is under way: nothing else may connect (automatic retries do not count). */
export const useConnectionBusy = (): boolean => useDeviceStore((s) => s.isConnecting || (s.connectionStatus === 'connecting' && !s.reconnecting));
