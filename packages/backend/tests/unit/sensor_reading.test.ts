import { SensorReading } from '@/core/entities/sensor_reading';
import { Sensor } from '@/core/entities/sensor';
import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { SensorValue } from '@/core/value_objects/sensor_reading';

describe('SensorReading (Entity)', () => {
  const buildSensor = () => {
    const device = Device.create({ name: 'Vgate iCar Pro', address: BLEAddress.create('AA:BB:CC:DD:EE:FF') });
    return Sensor.create({
      deviceId: device.id,
      did: DiagnosticIdentifier.create('IDE00193'),
      name: 'Presión Refrigerante',
      unit: 'bar'
    });
  };

  describe('creation', () => {
    it('creates a reading with timestamp and OK status when within range', () => {
      const sensor = buildSensor();
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      const before = Date.now();

      const reading = SensorReading.create({ sensorId: sensor.id, value });

      expect(reading.sensorId).toBe(sensor.id);
      expect(reading.value.value).toBe(12.5);
      expect(reading.timestamp).toBeInstanceOf(Date);
      expect(reading.timestamp.getTime()).toBeGreaterThanOrEqual(before);
      expect(reading.status).toBe('OK');
    });

    it('marks reading as OUT_OF_RANGE when value falls outside sensor range', () => {
      const sensor = buildSensor();
      const value = SensorValue.create({ value: 25, unit: 'bar', range: [5, 16] });

      const reading = SensorReading.create({ sensorId: sensor.id, value });

      expect(reading.status).toBe('OUT_OF_RANGE');
    });

    it('accepts an explicit timestamp for reconstruction (e.g. from persistence)', () => {
      const sensor = buildSensor();
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      const fixedTimestamp = new Date('2026-07-02T10:30:45.000Z');

      const reading = SensorReading.create({
        sensorId: sensor.id,
        value,
        timestamp: fixedTimestamp
      });

      expect(reading.timestamp).toEqual(fixedTimestamp);
    });

    it('rejects creation without a sensorId', () => {
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      expect(() =>
        SensorReading.create({
          // @ts-expect-error - deliberately testing runtime guard
          sensorId: undefined,
          value
        })
      ).toThrow();
    });

    it('rejects creation with empty sensorId string', () => {
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      expect(() => SensorReading.create({ sensorId: '', value })).toThrow();
    });

    it('each reading has a unique id even for the same sensor and value', () => {
      const sensor = buildSensor();
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });

      const r1 = SensorReading.create({ sensorId: sensor.id, value });
      const r2 = SensorReading.create({ sensorId: sensor.id, value });

      expect(r1.id).not.toBe(r2.id);
    });
  });

  describe('serialization for audit trail (traceability)', () => {
    it('toDTO() exposes all fields needed for auditability', () => {
      const sensor = buildSensor();
      const value = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      const reading = SensorReading.create({ sensorId: sensor.id, value });

      const dto = reading.toDTO();

      expect(dto).toMatchObject({
        sensorId: sensor.id,
        value: 12.5,
        unit: 'bar',
        status: 'OK'
      });
      expect(dto.timestamp).toBeDefined();
    });
  });
});
