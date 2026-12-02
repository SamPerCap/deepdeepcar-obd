import { BleManager, State, Device as NativeBleDevice } from 'react-native-ble-plx';
import { getSharedBleManager } from '@/infrastructure/ble/shared_ble_manager';
import { logInfo, logWarn, logError } from '@/lib/logger';

const SCAN_DURATION_MS = 30000;
const CONNECT_TIMEOUT_MS = 10000;

/**
 * BleErrorCode.LocationServicesDisabled of react-native-ble-plx: BLE scanning
 * on Android requires the system Location switch (GPS) to be
 * on, apart from the permission. It is not a permission — it is not solved with a
 * permission dialog, only by taking the user to the location settings.
 */
export const LOCATION_SERVICES_DISABLED_CODE = 601;

/**
 * True if the scan error is "location services disabled" (the
 * Location switch off, as opposed to a denied permission). Reads the
 * BleError `errorCode` defensively and falls back to the text just in case.
 */
export function isLocationServicesDisabledError(error: unknown): boolean {
  const code = (error as { errorCode?: number } | null)?.errorCode;
  if (code === LOCATION_SERVICES_DISABLED_CODE) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.toLowerCase().includes('location services');
}

export interface DiscoveredDevice {
  id: string;
  /** Advertised name (name or localName); null if the device advertises none. */
  name: string | null;
  rssi: number;
  /** Service UUIDs from the advert; null if it advertises none. */
  serviceUUIDs: string[] | null;
}

type DeviceFoundListener = (device: DiscoveredDevice) => void;
type ErrorListener = (error: Error) => void;
type ScanStoppedListener = () => void;

/**
 * Thin wrapper around react-native-ble-plx's BleManager (RF1-RF4).
 *
 * The rest of the app depends on this small interface (scan/connect),
 * never on the vendor SDK directly (SOLID: DI) — swapping BLE libraries
 * later only touches this file.
 */
export class BLEScanner {
  private readonly manager: BleManager;
  private deviceFoundListener: DeviceFoundListener | null = null;
  private errorListener: ErrorListener | null = null;
  private scanStoppedListener: ScanStoppedListener | null = null;
  private scanTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Ids already logged in this scan (repeated adverts are not logged). */
  private readonly loggedIds = new Set<string>();

  constructor() {
    this.manager = getSharedBleManager();
  }

  onDeviceFound(listener: DeviceFoundListener): void {
    this.deviceFoundListener = listener;
  }

  onError(listener: ErrorListener): void {
    this.errorListener = listener;
  }

  /** Fires when the scan ends, whether by timeout or by stopScan(). */
  onScanStopped(listener: ScanStoppedListener): void {
    this.scanStoppedListener = listener;
  }

  /**
   * True only if the Bluetooth adapter is on and available. Scanning
   * used to assume it was: with BT off `startDeviceScan`
   * finds nothing and the user does not know why. A failure while querying the
   * state is treated as "not ready" (conservative: better to warn than to scan
   * in vain).
   */
  async isBluetoothOn(): Promise<boolean> {
    try {
      const state = await this.manager.state();
      logInfo('ble_scanner', 'bluetooth state', { state });
      return state === State.PoweredOn;
    } catch (error) {
      logError('ble_scanner', 'bluetooth state check failed', { error: String(error) });
      return false;
    }
  }

  /**
   * Asks to turn Bluetooth on by showing the Android system dialog
   * (`BleManager.enable`, Android-only; blocks until PoweredOn). Returns
   * true if the adapter ends up on, false if the user rejects it or
   * the platform does not allow it (e.g. restrictions in recent Android),
   * so the caller falls back to a message instead of breaking.
   */
  async enableBluetooth(): Promise<boolean> {
    try {
      await this.manager.enable();
      logInfo('ble_scanner', 'bluetooth enabled via system prompt');
      return true;
    } catch (error) {
      logWarn('ble_scanner', 'enable bluetooth declined or unavailable', { error: String(error) });
      return false;
    }
  }

  /**
   * Scans for BLE devices for up to 30 seconds (NFR: performance), only
   * surfacing devices whose advertised name contains "Vgate" (BR1). The scan
   * runs in background until the 30s timeout (o `stopScan()`); `onScanStopped`
   * notifies at the end so the UI can remove the loading indicator.
   */
  async scan(): Promise<void> {
    logInfo('ble_scanner', 'scan started');
    this.loggedIds.clear();
    // allowDuplicates: every advert arrives again (on Android this already always happens;
    // the option only affects iOS) to refresh RSSI and the "last seen"
    // mark with which the screen discards devices that stop advertising.
    this.manager.startDeviceScan(null, { allowDuplicates: true }, (error, device) => {
      if (error) {
        logError('ble_scanner', 'scan error', { error: String(error) });
        this.errorListener?.(error);
        return;
      }
      this.handleScannedDevice(device);
    });

    this.scanTimeout = setTimeout(() => {
      this.finishScan();
    }, SCAN_DURATION_MS);
  }

  /** Cancels a scan in progress at the user's request ("Cancelar" button). */
  stopScan(): void {
    if (this.scanTimeout) {
      clearTimeout(this.scanTimeout);
    }
    this.finishScan();
  }

  /** Stops the SDK scan, clears the timeout and notifies only once. */
  private finishScan(): void {
    this.scanTimeout = null;
    this.manager.stopDeviceScan();
    logInfo('ble_scanner', 'scan stopped');
    this.scanStoppedListener?.();
  }

  /**
   * Connects to a device by address with a 10 second timeout (BR5), then
   * discovers its services/characteristics so it's ready for later reads.
   */
  async connect(address: string): Promise<void> {
    logInfo('ble_scanner', 'connecting', { address });
    try {
      const device = await this.manager.connectToDevice(address, { timeout: CONNECT_TIMEOUT_MS });
      await device.discoverAllServicesAndCharacteristics();
      logInfo('ble_scanner', 'connected', { address });
    } catch (error) {
      logError('ble_scanner', 'connect failed', { address, error: String(error) });
      throw error;
    }
  }

  private handleScannedDevice(device: NativeBleDevice | null): void {
    if (!device) {
      return;
    }

    // ALL devices are shown: filtering by the "Vgate" name hid
    // the adapter when it advertises another name (ELM327 clones: 'OBDII', 'V-LINK')
    // or when Android leaves `name` null and the real name lives in `localName`.
    // The user picks from the list; a null name is shown by its address.
    const name = device.name ?? device.localName ?? null;
    if (!this.loggedIds.has(device.id)) {
      this.loggedIds.add(device.id);
      logInfo('ble_scanner', 'device found', { id: device.id, name, serviceUUIDs: device.serviceUUIDs ?? null });
    }
    this.deviceFoundListener?.({
      id: device.id,
      name,
      rssi: device.rssi ?? 0,
      serviceUUIDs: device.serviceUUIDs ?? null
    });
  }
}
