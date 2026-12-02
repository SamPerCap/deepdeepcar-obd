import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';

describe('Device (Entity)', () => {
  const validAddress = () => BLEAddress.create('AA:BB:CC:DD:EE:FF');

  describe('creation', () => {
    it('creates a device with required fields and default status', () => {
      const device = Device.create({
        name: 'Vgate iCar Pro',
        address: validAddress()
      });

      expect(device.name).toBe('Vgate iCar Pro');
      expect(device.address.value).toBe('AA:BB:CC:DD:EE:FF');
      expect(device.status).toBe('disconnected');
      expect(device.id).toBeDefined();
      expect(typeof device.id).toBe('string');
      expect(device.lastConnected).toBeNull();
    });

    it('generates a unique id per instance', () => {
      const a = Device.create({ name: 'Device A', address: validAddress() });
      const b = Device.create({
        name: 'Device B',
        address: BLEAddress.create('11:22:33:44:55:66')
      });
      expect(a.id).not.toBe(b.id);
    });

    it('rejects an empty name', () => {
      expect(() =>
        Device.create({ name: '', address: validAddress() })
      ).toThrow();
    });

    it('rejects a whitespace-only name', () => {
      expect(() =>
        Device.create({ name: '   ', address: validAddress() })
      ).toThrow();
    });
  });

  describe('status transitions', () => {
    it('marks device as connected and updates lastConnected timestamp', () => {
      const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });
      const before = Date.now();

      device.markConnected();

      expect(device.status).toBe('connected');
      expect(device.lastConnected).not.toBeNull();
      expect(device.lastConnected!.getTime()).toBeGreaterThanOrEqual(before);
    });

    it('marks device as disconnected without clearing lastConnected history', () => {
      const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });
      device.markConnected();
      const connectedAt = device.lastConnected;

      device.markDisconnected();

      expect(device.status).toBe('disconnected');
      expect(device.lastConnected).toBe(connectedAt);
    });

    it('allows renaming the device', () => {
      const device = Device.create({ name: 'Old Name', address: validAddress() });
      device.rename('New Name');
      expect(device.name).toBe('New Name');
    });

    it('rejects renaming to an empty string', () => {
      const device = Device.create({ name: 'Old Name', address: validAddress() });
      expect(() => device.rename('')).toThrow();
      expect(device.name).toBe('Old Name');
    });
  });
});
