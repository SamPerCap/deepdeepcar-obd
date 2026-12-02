import { randomUUID } from 'crypto';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';

export interface SensorProps {
  deviceId: string;
  did: DiagnosticIdentifier;
  name: string;
  unit: string;
}

/**
 * Domain entity representing a single data point exposed by a device
 * (e.g. coolant pressure sensor identified by DID IDE00193).
 */
export class Sensor {
  private constructor(
    private readonly _id: string,
    private readonly _deviceId: string,
    private readonly _did: DiagnosticIdentifier,
    private readonly _name: string,
    private readonly _unit: string
  ) {}

  static create(props: SensorProps): Sensor {
    if (typeof props.deviceId !== 'string' || props.deviceId.trim().length === 0) {
      throw new Error('Sensor requires a non-empty deviceId.');
    }
    if (typeof props.name !== 'string' || props.name.trim().length === 0) {
      throw new Error('Sensor name must be a non-empty string.');
    }
    if (typeof props.unit !== 'string' || props.unit.trim().length === 0) {
      throw new Error('Sensor unit must be a non-empty string.');
    }

    return new Sensor(randomUUID(), props.deviceId, props.did, props.name, props.unit);
  }

  get id(): string {
    return this._id;
  }

  get deviceId(): string {
    return this._deviceId;
  }

  get did(): DiagnosticIdentifier {
    return this._did;
  }

  get name(): string {
    return this._name;
  }

  get unit(): string {
    return this._unit;
  }
}
