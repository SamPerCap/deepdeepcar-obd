import { BleManager, State, Device as NativeBleDevice } from 'react-native-ble-plx';
import { getSharedBleManager } from '@/infrastructure/ble/shared_ble_manager';
import { logInfo, logWarn, logError } from '@/lib/logger';

const SCAN_DURATION_MS = 30000;
const CONNECT_TIMEOUT_MS = 10000;

/**
 * BleErrorCode.LocationServicesDisabled de react-native-ble-plx: el escaneo BLE
 * en Android exige que el interruptor de Ubicación del sistema (GPS) esté
 * encendido, aparte del permiso. No es un permiso — no se resuelve con un
 * diálogo de permiso, solo llevando al usuario a los ajustes de ubicación.
 */
export const LOCATION_SERVICES_DISABLED_CODE = 601;

/**
 * True si el error del escaneo es "servicios de ubicación desactivados" (el
 * interruptor de Ubicación apagado, distinto de un permiso denegado). Lee el
 * `errorCode` de BleError de forma defensiva y cae al texto por si acaso.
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
  /** Nombre anunciado (name o localName); null si el dispositivo no anuncia ninguno. */
  name: string | null;
  rssi: number;
  /** UUIDs de servicio del anuncio; null si no anuncia ninguno. */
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
  /** Ids ya registrados en el log en este escaneo (los anuncios repetidos no se registran). */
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

  /** Se dispara cuando el escaneo termina, ya sea por timeout o por stopScan(). */
  onScanStopped(listener: ScanStoppedListener): void {
    this.scanStoppedListener = listener;
  }

  /**
   * True solo si el adaptador Bluetooth está encendido y disponible. El
   * escaneo asumía antes que lo estaba: con el BT apagado `startDeviceScan`
   * no encuentra nada y el usuario no sabe por qué. Un fallo al consultar el
   * estado se trata como "no listo" (conservador: mejor avisar que escanear
   * en vano).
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
   * Pide encender el Bluetooth mostrando el diálogo del sistema de Android
   * (`BleManager.enable`, Android-only; bloquea hasta PoweredOn). Devuelve
   * true si el adaptador queda encendido, false si el usuario lo rechaza o
   * la plataforma no lo permite (p. ej. restricciones de Android reciente),
   * para que el llamador caiga a un mensaje en vez de romper.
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
   * avisa al final para que la UI pueda quitar el indicador de carga.
   */
  async scan(): Promise<void> {
    logInfo('ble_scanner', 'scan started');
    this.loggedIds.clear();
    // allowDuplicates: cada anuncio llega de nuevo (en Android ya ocurre siempre;
    // la opción afecta a iOS) para refrescar RSSI y la marca "visto por última
    // vez" con la que la pantalla descarta los que dejan de anunciarse.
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

  /** Cancela un escaneo en curso a petición del usuario (botón "Cancelar"). */
  stopScan(): void {
    if (this.scanTimeout) {
      clearTimeout(this.scanTimeout);
    }
    this.finishScan();
  }

  /** Para el escaneo del SDK, limpia el timeout y notifica una sola vez. */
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

    // Se muestran TODOS los dispositivos: filtrar por nombre "Vgate" ocultaba
    // el adaptador cuando anuncia otro nombre (clones ELM327: 'OBDII', 'V-LINK')
    // o cuando Android deja `name` en null y el nombre real vive en `localName`.
    // El usuario elige de la lista; el nombre nulo se muestra por su dirección.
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
