import { InvalidBLEAddressError } from '@/core/exceptions/parse_error';

const MAC_ADDRESS_PATTERN = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;

/**
 * Value object representing a Bluetooth Low Energy MAC address.
 * Guarantees a normalized (uppercase) XX:XX:XX:XX:XX:XX format.
 */
export class BLEAddress {
  private constructor(private readonly normalized: string) {}

  static create(rawValue: string): BLEAddress {
    if (typeof rawValue !== 'string' || rawValue.length === 0) {
      throw new InvalidBLEAddressError(rawValue);
    }

    const normalized = rawValue.toUpperCase();
    if (!MAC_ADDRESS_PATTERN.test(normalized)) {
      throw new InvalidBLEAddressError(rawValue);
    }

    return new BLEAddress(normalized);
  }

  get value(): string {
    return this.normalized;
  }

  equals(other: BLEAddress): boolean {
    return this.normalized === other.normalized;
  }

  toString(): string {
    return this.normalized;
  }
}
