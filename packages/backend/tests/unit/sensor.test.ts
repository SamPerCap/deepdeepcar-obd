import { Sensor } from '@/core/entities/sensor';
import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';

describe('Sensor (Entity)', () => {
  const buildDevice = () =>
    Device.create({ name: 'Vgate iCar Pro', address: BLEAddress.create('AA:BB:CC:DD:EE:FF') });

  describe('creation and relation to Device', () => {
    it('creates a sensor linked to an existing device id', () => {
      const device = buildDevice();
      const sensor = Sensor.create({
        deviceId: device.id,
        did: DiagnosticIdentifier.create('IDE00193'),
        name: 'Presión Refrigerante',
        unit: 'bar'
      });

      expect(sensor.deviceId).toBe(device.id);
      expect(sensor.did.value).toBe('IDE00193');
      expect(sensor.name).toBe('Presión Refrigerante');
      expect(sensor.unit).toBe('bar');
      expect(sensor.id).toBeDefined();
    });

    it('rejects creation without a deviceId', () => {
      expect(() =>
        Sensor.create({
          // @ts-expect-error - deliberately testing runtime guard
          deviceId: undefined,
          did: DiagnosticIdentifier.create('IDE00193'),
          name: 'Presión Refrigerante',
          unit: 'bar'
        })
      ).toThrow();
    });

    it('rejects creation with empty deviceId string', () => {
      expect(() =>
        Sensor.create({
          deviceId: '',
          did: DiagnosticIdentifier.create('IDE00193'),
          name: 'Presión Refrigerante',
          unit: 'bar'
        })
      ).toThrow();
    });

    it('rejects an empty sensor name', () => {
      const device = buildDevice();
      expect(() =>
        Sensor.create({
          deviceId: device.id,
          did: DiagnosticIdentifier.create('IDE00193'),
          name: '',
          unit: 'bar'
        })
      ).toThrow();
    });

    it('rejects an empty unit', () => {
      const device = buildDevice();
      expect(() =>
        Sensor.create({
          deviceId: device.id,
          did: DiagnosticIdentifier.create('IDE00193'),
          name: 'Presión Refrigerante',
          unit: ''
        })
      ).toThrow();
    });

    it('two sensors for the same device have distinct ids', () => {
      const device = buildDevice();
      const s1 = Sensor.create({
        deviceId: device.id,
        did: DiagnosticIdentifier.create('IDE00193'),
        name: 'Presión',
        unit: 'bar'
      });
      const s2 = Sensor.create({
        deviceId: device.id,
        did: DiagnosticIdentifier.create('IDE00201'),
        name: 'Corriente',
        unit: 'mA'
      });

      expect(s1.id).not.toBe(s2.id);
      expect(s1.deviceId).toBe(s2.deviceId);
    });
  });
});
