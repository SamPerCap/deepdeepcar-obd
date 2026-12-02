import { randomUUID } from 'crypto';
import { BLEAddress } from '@/core/value_objects/ble_address';

export type DeviceStatus = 'connected' | 'disconnected';

export interface DeviceProps {
  name: string;
  address: BLEAddress;
}

/**
 * Domain entity representing a paired diagnostic device (e.g. Vgate iCar Pro).
 * Tracks connection status and history without knowing how the connection
 * is physically established (that's IDeviceConnector's job).
 */
export class Device {
  private constructor(
    private readonly _id: string,
    private _name: string,
    private readonly _address: BLEAddress,
    private _status: DeviceStatus,
    private _lastConnected: Date | null,
    private _isFavorite: boolean = false
  ) {}

  static create(props: DeviceProps): Device {
    const name = Device.assertValidName(props.name);
    return new Device(randomUUID(), name, props.address, 'disconnected', null);
  }

  private static assertValidName(name: string): string {
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new Error('Device name must be a non-empty string.');
    }
    return name;
  }

  get id(): string {
    return this._id;
  }

  get name(): string {
    return this._name;
  }

  get address(): BLEAddress {
    return this._address;
  }

  get status(): DeviceStatus {
    return this._status;
  }

  get lastConnected(): Date | null {
    return this._lastConnected;
  }

  get isFavorite(): boolean {
    return this._isFavorite;
  }

  setFavorite(value: boolean): void {
    if (typeof value !== 'boolean') {
      throw new Error('isFavorite must be a boolean.');
    }
    this._isFavorite = value;
  }

  markConnected(): void {
    this._status = 'connected';
    this._lastConnected = new Date();
  }

  markDisconnected(): void {
    this._status = 'disconnected';
  }

  rename(newName: string): void {
    this._name = Device.assertValidName(newName);
  }

  /**
   * BR4: identity is the BLE MAC address, not the name — two devices are
   * duplicates of each other when their addresses match, regardless of id
   * or display name. Symmetric by construction (BLEAddress.equals()).
   */
  isDuplicate(other: Device): boolean {
    return this._address.equals(other._address);
  }
}
