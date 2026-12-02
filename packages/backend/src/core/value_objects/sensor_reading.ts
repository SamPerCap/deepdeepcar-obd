import { InvalidSensorValueError } from '@/core/exceptions/parse_error';

export type SensorValueRange = [min: number, max: number];

export interface SensorValueProps {
  value: number;
  unit: string;
  range: SensorValueRange;
}

/**
 * Value object representing a single measured sensor value, its unit,
 * and the expected operating range for that sensor.
 *
 * Note: an out-of-range value is still a *valid* construction (it reflects
 * a real-world reading) — range violations are exposed via isWithinRange(),
 * not by throwing.
 */
export class SensorValue {
  private constructor(
    private readonly _value: number,
    private readonly _unit: string,
    private readonly _range: SensorValueRange
  ) {}

  static create(props: SensorValueProps): SensorValue {
    const { value, unit, range } = props;

    if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
      throw new InvalidSensorValueError(`Invalid sensor value: ${String(value)}. Must be a finite number.`);
    }

    if (typeof unit !== 'string' || unit.trim().length === 0) {
      throw new InvalidSensorValueError('Sensor value unit must be a non-empty string.');
    }

    if (!Array.isArray(range) || range.length !== 2) {
      throw new InvalidSensorValueError('Sensor value range must be a [min, max] tuple.');
    }

    const [min, max] = range;
    if (typeof min !== 'number' || typeof max !== 'number' || min > max) {
      throw new InvalidSensorValueError(`Invalid sensor value range: [${min}, ${max}]. min must be <= max.`);
    }

    return new SensorValue(value, unit, [min, max]);
  }

  get value(): number {
    return this._value;
  }

  get unit(): string {
    return this._unit;
  }

  get range(): SensorValueRange {
    return this._range;
  }

  isWithinRange(): boolean {
    const [min, max] = this._range;
    return this._value >= min && this._value <= max;
  }
}
