import { SensorValue } from '@/core/value_objects/sensor_reading';
import { InvalidSensorValueError } from '@/core/exceptions/parse_error';

describe('SensorValue (Value Object)', () => {
  describe('valid values within range', () => {
    it('creates a value within [min, max]', () => {
      const sensorValue = SensorValue.create({ value: 12.5, unit: 'bar', range: [5, 16] });
      expect(sensorValue.value).toBe(12.5);
      expect(sensorValue.unit).toBe('bar');
      expect(sensorValue.range).toEqual([5, 16]);
    });

    it('accepts value exactly at the lower bound', () => {
      const sensorValue = SensorValue.create({ value: 5, unit: 'bar', range: [5, 16] });
      expect(sensorValue.value).toBe(5);
      expect(sensorValue.isWithinRange()).toBe(true);
    });

    it('accepts value exactly at the upper bound', () => {
      const sensorValue = SensorValue.create({ value: 16, unit: 'bar', range: [5, 16] });
      expect(sensorValue.value).toBe(16);
      expect(sensorValue.isWithinRange()).toBe(true);
    });

    it('accepts zero as a valid value when in range', () => {
      const sensorValue = SensorValue.create({ value: 0, unit: 'mA', range: [0, 100] });
      expect(sensorValue.value).toBe(0);
    });

    it('accepts negative values when range allows it', () => {
      const sensorValue = SensorValue.create({ value: -10, unit: 'C', range: [-40, 120] });
      expect(sensorValue.value).toBe(-10);
      expect(sensorValue.isWithinRange()).toBe(true);
    });
  });

  describe('out-of-range but still constructible values', () => {
    it('flags a value above the max as out of range without throwing', () => {
      const sensorValue = SensorValue.create({ value: 25, unit: 'bar', range: [5, 16] });
      expect(sensorValue.isWithinRange()).toBe(false);
    });

    it('flags a value below the min as out of range without throwing', () => {
      const sensorValue = SensorValue.create({ value: 1.5, unit: 'bar', range: [5, 16] });
      expect(sensorValue.isWithinRange()).toBe(false);
    });
  });

  describe('invalid construction', () => {
    it('rejects NaN as value', () => {
      expect(() =>
        SensorValue.create({ value: NaN, unit: 'bar', range: [5, 16] })
      ).toThrow(InvalidSensorValueError);
    });

    it('rejects when min is greater than max', () => {
      expect(() =>
        SensorValue.create({ value: 10, unit: 'bar', range: [16, 5] })
      ).toThrow(InvalidSensorValueError);
    });

    it('rejects empty unit string', () => {
      expect(() =>
        SensorValue.create({ value: 10, unit: '', range: [5, 16] })
      ).toThrow(InvalidSensorValueError);
    });

    it('rejects null value', () => {
      expect(() =>
        // @ts-expect-error - deliberately testing runtime guard
        SensorValue.create({ value: null, unit: 'bar', range: [5, 16] })
      ).toThrow(InvalidSensorValueError);
    });

    it('rejects undefined range', () => {
      expect(() =>
        // @ts-expect-error - deliberately testing runtime guard
        SensorValue.create({ value: 10, unit: 'bar', range: undefined })
      ).toThrow(InvalidSensorValueError);
    });

    it('rejects Infinity as value', () => {
      expect(() =>
        SensorValue.create({ value: Infinity, unit: 'bar', range: [5, 16] })
      ).toThrow(InvalidSensorValueError);
    });
  });
});
