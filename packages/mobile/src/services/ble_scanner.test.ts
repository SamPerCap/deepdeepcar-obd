/**
 * SPEC 0002 (BLE Device Discovery & Pairing) — Mobile BLE Tests.
 *
 * BLEScanner wraps react-native-ble-plx's BleManager so the rest of the
 * app depends on our own small interface (scan/connect), not the vendor
 * SDK directly (SOLID: DI, easier to fake in tests).
 *
 * react-native-ble-plx is mocked entirely: no real Bluetooth hardware is
 * exercised, matching how BLEConnection is unit-tested on the backend side.
 */

const mockStartDeviceScan = jest.fn();
const mockStopDeviceScan = jest.fn();
const mockConnectToDevice = jest.fn();
const mockDiscoverAllServicesAndCharacteristics = jest.fn();
/** Estado del adaptador (isBluetoothOn) — añadido con la comprobación previa al escaneo. */
const mockState = jest.fn();
/** Diálogo nativo de encendido del BT (enableBluetooth). */
const mockEnable = jest.fn();

jest.mock('react-native-ble-plx', () => {
  return {
    BleManager: jest.fn().mockImplementation(() => ({
      startDeviceScan: mockStartDeviceScan,
      stopDeviceScan: mockStopDeviceScan,
      connectToDevice: mockConnectToDevice,
      state: mockState,
      enable: mockEnable
    })),
    State: { PoweredOn: 'PoweredOn', PoweredOff: 'PoweredOff', Unauthorized: 'Unauthorized' }
  };
});

/**
 * SPEC 0029 (contract §3.5/§0) — scan()/connect()/handleScannedDevice are now
 * instrumented with logInfo/logError. `@/lib/logger` is mocked (the real
 * SQLite-backed logger is unsafe to exercise unmocked here — see contract
 * §0) so CA4 can assert the logger is called with the right tag/level.
 */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

import { BLEScanner, isLocationServicesDisabledError, LOCATION_SERVICES_DISABLED_CODE } from './ble_scanner';
import { logInfo, logError } from '@/lib/logger';

describe('BLEScanner (SPEC 0002)', () => {
  let scanner: BLEScanner;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    scanner = new BLEScanner();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('scan()', () => {
    it('emits devices discovered by the underlying BleManager', async () => {
      mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
        callback(null, { id: 'device-1', name: 'Vgate iCar Pro', rssi: -45 });
      });

      const onDeviceFound = jest.fn();
      scanner.onDeviceFound(onDeviceFound);
      await scanner.scan();

      expect(onDeviceFound).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'device-1', name: 'Vgate iCar Pro', rssi: -45 })
      );
    });

    it('expone los UUIDs de servicio anunciados (null si no hay) y pide anuncios repetidos para refrescar RSSI', async () => {
      mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
        callback(null, { id: 'a', name: 'IOS-Vlink', rssi: -31, serviceUUIDs: ['0000fff0-0000-1000-8000-00805f9b34fb'] });
        callback(null, { id: 'b', name: null, rssi: -80 });
      });

      const onDeviceFound = jest.fn();
      scanner.onDeviceFound(onDeviceFound);
      await scanner.scan();

      expect(mockStartDeviceScan).toHaveBeenCalledWith(null, { allowDuplicates: true }, expect.any(Function));
      expect(onDeviceFound).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'a', serviceUUIDs: ['0000fff0-0000-1000-8000-00805f9b34fb'] })
      );
      expect(onDeviceFound).toHaveBeenCalledWith(expect.objectContaining({ id: 'b', serviceUUIDs: null }));
    });

    it('starts the underlying BLE scan exactly once per scan() call', async () => {
      mockStartDeviceScan.mockImplementation(() => undefined);
      await scanner.scan();
      expect(mockStartDeviceScan).toHaveBeenCalledTimes(1);
    });

    it('stops scanning automatically after 30 seconds (NFR: performance)', async () => {
      mockStartDeviceScan.mockImplementation(() => undefined);
      await scanner.scan();

      expect(mockStopDeviceScan).not.toHaveBeenCalled();
      jest.advanceTimersByTime(30000);
      expect(mockStopDeviceScan).toHaveBeenCalledTimes(1);
    });

    it('propagates BLE adapter errors emitted during scanning', async () => {
      const onError = jest.fn();
      mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
        callback(new Error('Bluetooth is powered off'), null);
      });

      scanner.onError(onError);
      await scanner.scan();

      expect(onError).toHaveBeenCalledWith(expect.any(Error));
    });

    describe('surfaces ALL devices (sin filtro por nombre — antes solo "Vgate" ocultaba el adaptador)', () => {
      it('incluye un dispositivo con cualquier nombre, no solo "Vgate"', async () => {
        mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
          callback(null, { id: 'device-2', name: 'OBDII', rssi: -60 });
        });

        const onDeviceFound = jest.fn();
        scanner.onDeviceFound(onDeviceFound);
        await scanner.scan();

        expect(onDeviceFound).toHaveBeenCalledWith(expect.objectContaining({ id: 'device-2', name: 'OBDII' }));
      });

      it('usa localName cuando name es null (Android suele dejar name vacío)', async () => {
        mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
          callback(null, { id: 'device-3', name: null, localName: 'V-LINK', rssi: -55 });
        });

        const onDeviceFound = jest.fn();
        scanner.onDeviceFound(onDeviceFound);
        await scanner.scan();

        expect(onDeviceFound).toHaveBeenCalledWith(expect.objectContaining({ id: 'device-3', name: 'V-LINK' }));
      });

      it('emite el dispositivo con name null cuando no anuncia ningún nombre (se elegirá por dirección)', async () => {
        mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
          callback(null, { id: 'device-4', name: null, localName: null, rssi: -70 });
        });

        const onDeviceFound = jest.fn();
        scanner.onDeviceFound(onDeviceFound);
        await scanner.scan();

        expect(onDeviceFound).toHaveBeenCalledWith(expect.objectContaining({ id: 'device-4', name: null }));
      });
    });
  });

  describe('connect(address)', () => {
    it('connects successfully and discovers services/characteristics', async () => {
      mockConnectToDevice.mockResolvedValue({
        discoverAllServicesAndCharacteristics: mockDiscoverAllServicesAndCharacteristics
      });
      mockDiscoverAllServicesAndCharacteristics.mockResolvedValue(undefined);

      await expect(scanner.connect('AA:BB:CC:DD:EE:FF')).resolves.toBeUndefined();

      expect(mockConnectToDevice).toHaveBeenCalledWith(
        'AA:BB:CC:DD:EE:FF',
        expect.objectContaining({ timeout: 10000 })
      );
      expect(mockDiscoverAllServicesAndCharacteristics).toHaveBeenCalledTimes(1);
    });

    it('rejects with a TimeoutError after 10 seconds when the device never responds (BR5)', async () => {
      mockConnectToDevice.mockImplementation(
        () =>
          new Promise((_resolve, reject) => {
            setTimeout(() => reject(new Error('Connection timeout')), 10000);
          })
      );

      const connectPromise = scanner.connect('AA:BB:CC:DD:EE:FF');
      const assertion = expect(connectPromise).rejects.toThrow();

      jest.advanceTimersByTime(10000);
      await assertion;
    });

    it('surfaces a rejected pairing as a connection error, not a silent failure', async () => {
      mockConnectToDevice.mockRejectedValue(new Error('Pairing rejected by user'));

      await expect(scanner.connect('AA:BB:CC:DD:EE:FF')).rejects.toThrow(/rejected/i);
    });

    it('does not leave a dangling connection attempt when the device is offline', async () => {
      mockConnectToDevice.mockRejectedValue(new Error('Device offline'));

      await expect(scanner.connect('AA:BB:CC:DD:EE:FF')).rejects.toThrow();
      expect(mockDiscoverAllServicesAndCharacteristics).not.toHaveBeenCalled();
    });
  });

  describe('CA4: structured logging (SPEC 0029)', () => {
    it('logs logInfo with tag "ble_scanner" when a scan starts and when a device is found', async () => {
      mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
        callback(null, { id: 'device-1', name: 'Vgate iCar Pro', rssi: -45 });
      });

      await scanner.scan();

      expect(logInfo).toHaveBeenCalledWith('ble_scanner', 'scan started');
      expect(logInfo).toHaveBeenCalledWith('ble_scanner', expect.any(String), expect.objectContaining({ id: 'device-1' }));
      expect(logError).not.toHaveBeenCalled();
    });

    it('logs logInfo with tag "ble_scanner" when the scan auto-stops', async () => {
      mockStartDeviceScan.mockImplementation(() => undefined);

      await scanner.scan();
      jest.advanceTimersByTime(30000);

      expect(logInfo).toHaveBeenCalledWith('ble_scanner', 'scan stopped');
    });

    it('logs logError with tag "ble_scanner" when the underlying scan reports an error', async () => {
      mockStartDeviceScan.mockImplementation((_uuids, _options, callback) => {
        callback(new Error('Bluetooth is powered off'), null);
      });

      await scanner.scan();

      expect(logError).toHaveBeenCalledWith('ble_scanner', expect.any(String), expect.any(Object));
    });

    it('logs logInfo with tag "ble_scanner" on a successful connect()', async () => {
      mockConnectToDevice.mockResolvedValue({
        discoverAllServicesAndCharacteristics: mockDiscoverAllServicesAndCharacteristics
      });
      mockDiscoverAllServicesAndCharacteristics.mockResolvedValue(undefined);

      await scanner.connect('AA:BB:CC:DD:EE:FF');

      expect(logInfo).toHaveBeenCalledWith('ble_scanner', expect.any(String), expect.objectContaining({ address: 'AA:BB:CC:DD:EE:FF' }));
      expect(logError).not.toHaveBeenCalled();
    });

    it('logs logError with tag "ble_scanner" when connect() fails', async () => {
      mockConnectToDevice.mockRejectedValue(new Error('Device offline'));

      await expect(scanner.connect('AA:BB:CC:DD:EE:FF')).rejects.toThrow();

      expect(logError).toHaveBeenCalledWith(
        'ble_scanner',
        expect.stringContaining('failed'),
        expect.objectContaining({ address: 'AA:BB:CC:DD:EE:FF' })
      );
    });
  });

  describe('isBluetoothOn (comprobación previa al escaneo)', () => {
    it('devuelve true cuando el adaptador está encendido', async () => {
      mockState.mockResolvedValue('PoweredOn');

      await expect(scanner.isBluetoothOn()).resolves.toBe(true);
    });

    it('devuelve false cuando el adaptador está apagado', async () => {
      mockState.mockResolvedValue('PoweredOff');

      await expect(scanner.isBluetoothOn()).resolves.toBe(false);
    });

    it('devuelve false (conservador) y loguea si consultar el estado lanza', async () => {
      mockState.mockRejectedValue(new Error('manager destroyed'));

      await expect(scanner.isBluetoothOn()).resolves.toBe(false);
      expect(logError).toHaveBeenCalledWith(
        'ble_scanner',
        expect.stringContaining('bluetooth state'),
        expect.any(Object)
      );
    });
  });

  describe('enableBluetooth (diálogo nativo de encendido)', () => {
    it('devuelve true cuando el usuario acepta encender el BT', async () => {
      mockEnable.mockResolvedValue(undefined);

      await expect(scanner.enableBluetooth()).resolves.toBe(true);
      expect(mockEnable).toHaveBeenCalledTimes(1);
    });

    it('devuelve false cuando el usuario lo rechaza o la plataforma no lo permite', async () => {
      mockEnable.mockRejectedValue(new Error('user rejected'));

      await expect(scanner.enableBluetooth()).resolves.toBe(false);
    });
  });
});

describe('isLocationServicesDisabledError', () => {
  it('reconoce el BleError por su errorCode 601', () => {
    expect(isLocationServicesDisabledError({ errorCode: LOCATION_SERVICES_DISABLED_CODE })).toBe(true);
  });

  it('reconoce el fallo por el texto del mensaje (fallback)', () => {
    expect(isLocationServicesDisabledError(new Error('Location services are disabled'))).toBe(true);
  });

  it('no confunde otros errores de escaneo', () => {
    expect(isLocationServicesDisabledError(new Error('Device disconnected'))).toBe(false);
    expect(isLocationServicesDisabledError({ errorCode: 201 })).toBe(false);
    expect(isLocationServicesDisabledError(null)).toBe(false);
  });
});
