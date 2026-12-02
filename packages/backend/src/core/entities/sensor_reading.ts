import { randomUUID } from 'crypto';
import { SensorValue } from '@/core/value_objects/sensor_reading';

export type SensorReadingStatus = 'OK' | 'OUT_OF_RANGE';

export interface SensorReadingProps {
  sensorId: string;
  value: SensorValue;
  timestamp?: Date;
}

export interface SensorReadingDTO {
  sensorId: string;
  value: number;
  unit: string;
  status: SensorReadingStatus;
  timestamp: string;
}

/**
 * Domain entity representing a single recorded sensor reading,
 * traceable for audit purposes (BR3, PROJECT_DEFINITION.md).
 */
export class SensorReading {
  private constructor(
    private readonly _id: string,
    private readonly _sensorId: string,
    private readonly _value: SensorValue,
    private readonly _timestamp: Date,
    private readonly _status: SensorReadingStatus
  ) {}

  static create(props: SensorReadingProps): SensorReading {
    if (typeof props.sensorId !== 'string' || props.sensorId.trim().length === 0) {
      throw new Error('SensorReading requires a non-empty sensorId.');
    }

    const timestamp = props.timestamp ?? new Date();
    const status: SensorReadingStatus = props.value.isWithinRange() ? 'OK' : 'OUT_OF_RANGE';

    return new SensorReading(randomUUID(), props.sensorId, props.value, timestamp, status);
  }

  get id(): string {
    return this._id;
  }

  get sensorId(): string {
    return this._sensorId;
  }

  get value(): SensorValue {
    return this._value;
  }

  get timestamp(): Date {
    return this._timestamp;
  }

  get status(): SensorReadingStatus {
    return this._status;
  }

  toDTO(): SensorReadingDTO {
    return {
      sensorId: this._sensorId,
      value: this._value.value,
      unit: this._value.unit,
      status: this._status,
      timestamp: this._timestamp.toISOString()
    };
  }
}
