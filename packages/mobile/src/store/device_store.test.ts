/**
 * SPEC 0002 (BLE Device Discovery & Pairing) — Mobile Store Tests.
 *
 * device_store.ts is scaffolded in SPEC 0001 (connectionStatus /
 * connectedDeviceName only). This SPEC extends it with the device list
 * and selection state described in the SPEC's "Zustand Store" notes
 * (devices, selectedDevice, addDevice, selectDevice).
 */
import { useDeviceStore } from './device_store';

const sampleDevice = {
  id: 'device-1',
  address: 'AA:BB:CC:DD:EE:FF',
  name: 'Vgate iCar Pro',
  rssi: -45
};

const otherDevice = {
  id: 'device-2',
  address: '11:22:33:44:55:66',
  name: 'Vgate iCar Pro (2)',
  rssi: -60
};

describe('useDeviceStore (SPEC 0002)', () => {
  afterEach(() => {
    useDeviceStore.setState({
      connectionStatus: 'disconnected',
      connectedDeviceName: null,
      devices: [],
      selectedDevice: null,
      isConnecting: false
    });
  });

  describe('addDevice()', () => {
    it('adds a device to the devices list', () => {
      useDeviceStore.getState().addDevice(sampleDevice);
      expect(useDeviceStore.getState().devices).toEqual([sampleDevice]);
    });

    it('appends without discarding previously discovered devices', () => {
      useDeviceStore.getState().addDevice(sampleDevice);
      useDeviceStore.getState().addDevice(otherDevice);

      expect(useDeviceStore.getState().devices).toHaveLength(2);
      expect(useDeviceStore.getState().devices).toEqual([sampleDevice, otherDevice]);
    });

    it('does not add the exact same device object twice (no duplicate ids in scan results)', () => {
      useDeviceStore.getState().addDevice(sampleDevice);
      useDeviceStore.getState().addDevice(sampleDevice);

      const ids = useDeviceStore.getState().devices.map((d) => d.id);
      expect(ids.filter((id) => id === sampleDevice.id)).toHaveLength(1);
    });
  });

  describe('addDevice() como upsert (anuncios repetidos)', () => {
    it('un nuevo anuncio del mismo id refresca RSSI y lastSeenAt sin duplicar', () => {
      useDeviceStore.getState().addDevice({ ...sampleDevice, lastSeenAt: 1 });
      useDeviceStore.getState().addDevice({ ...sampleDevice, rssi: -70, lastSeenAt: 2 });

      expect(useDeviceStore.getState().devices).toEqual([{ ...sampleDevice, rssi: -70, lastSeenAt: 2 }]);
    });

    it('un anuncio sin nombre ni UUIDs no borra los ya vistos', () => {
      useDeviceStore.getState().addDevice({ ...sampleDevice, serviceUUIDs: ['fff0'] });
      useDeviceStore.getState().addDevice({ ...sampleDevice, name: null, serviceUUIDs: null });

      expect(useDeviceStore.getState().devices[0]).toMatchObject({ name: 'Vgate iCar Pro', serviceUUIDs: ['fff0'] });
    });
  });

  describe('clearDevices() / retainDevices()', () => {
    it('clearDevices vacía la lista; retainDevices conserva solo los ids dados', () => {
      useDeviceStore.getState().addDevice(sampleDevice);
      useDeviceStore.getState().addDevice(otherDevice);

      useDeviceStore.getState().retainDevices(['device-2']);
      expect(useDeviceStore.getState().devices).toEqual([otherDevice]);

      useDeviceStore.getState().clearDevices();
      expect(useDeviceStore.getState().devices).toEqual([]);
    });
  });

  describe('selectDevice()', () => {
    it('sets selectedDevice to the given device', () => {
      useDeviceStore.getState().selectDevice(sampleDevice);
      expect(useDeviceStore.getState().selectedDevice).toEqual(sampleDevice);
    });

    it('allows clearing the selection by passing null', () => {
      useDeviceStore.getState().selectDevice(sampleDevice);
      useDeviceStore.getState().selectDevice(null);
      expect(useDeviceStore.getState().selectedDevice).toBeNull();
    });

    it('replaces a previous selection rather than merging', () => {
      useDeviceStore.getState().selectDevice(sampleDevice);
      useDeviceStore.getState().selectDevice(otherDevice);
      expect(useDeviceStore.getState().selectedDevice).toEqual(otherDevice);
    });
  });

  describe('connection status (SPEC 0001 baseline, still respected)', () => {
    it('setConnectionStatus updates connectionStatus', () => {
      useDeviceStore.getState().setConnectionStatus('connecting');
      expect(useDeviceStore.getState().connectionStatus).toBe('connecting');
    });

    it('setConnectedDeviceName updates connectedDeviceName', () => {
      useDeviceStore.getState().setConnectedDeviceName('Vgate iCar Pro');
      expect(useDeviceStore.getState().connectedDeviceName).toBe('Vgate iCar Pro');
    });
  });
});
