import { BLEAddress } from '@/core/value_objects/ble_address';
import { InvalidBLEAddressError } from '@/core/exceptions/parse_error';

describe('BLEAddress (Value Object)', () => {
  describe('valid MAC addresses', () => {
    it.each([
      '00:11:22:33:44:55',
      'AA:BB:CC:DD:EE:FF',
      'aa:bb:cc:dd:ee:ff',
      'A1:b2:C3:d4:E5:f6',
      '00:00:00:00:00:00',
      'FF:FF:FF:FF:FF:FF'
    ])('accepts "%s" as a well-formed MAC address', (value) => {
      const address = BLEAddress.create(value);
      expect(address.value).toBe(value.toUpperCase());
    });

    it('normalizes lowercase input to uppercase', () => {
      const address = BLEAddress.create('aa:bb:cc:dd:ee:ff');
      expect(address.value).toBe('AA:BB:CC:DD:EE:FF');
    });

    it('exposes equality comparison based on normalized value', () => {
      const a = BLEAddress.create('AA:BB:CC:DD:EE:FF');
      const b = BLEAddress.create('aa:bb:cc:dd:ee:ff');
      expect(a.equals(b)).toBe(true);
    });

    it('toString() returns the normalized address', () => {
      const address = BLEAddress.create('aa:bb:cc:dd:ee:ff');
      expect(address.toString()).toBe('AA:BB:CC:DD:EE:FF');
    });
  });

  describe('invalid MAC addresses', () => {
    it.each([
      ['too few octets', '00:11:22:33:44'],
      ['too many octets', '00:11:22:33:44:55:66'],
      ['wrong separator (dash)', '00-11-22-33-44-55'],
      ['no separator', '001122334455'],
      ['non-hex characters', 'ZZ:11:22:33:44:55'],
      ['single-digit octet', '0:11:22:33:44:55'],
      ['trailing colon', '00:11:22:33:44:55:'],
      ['leading colon', ':00:11:22:33:44:55'],
      ['whitespace padded', ' 00:11:22:33:44:55'],
      ['random string', 'not-a-mac-address']
    ])('rejects malformed address: %s ("%s")', (_label, value) => {
      expect(() => BLEAddress.create(value)).toThrow(InvalidBLEAddressError);
    });

    it('rejects empty string', () => {
      expect(() => BLEAddress.create('')).toThrow(InvalidBLEAddressError);
    });

    it('rejects null', () => {
      // @ts-expect-error - deliberately testing runtime guard against invalid input
      expect(() => BLEAddress.create(null)).toThrow(InvalidBLEAddressError);
    });

    it('rejects undefined', () => {
      // @ts-expect-error - deliberately testing runtime guard against invalid input
      expect(() => BLEAddress.create(undefined)).toThrow(InvalidBLEAddressError);
    });

    it('error message includes the offending value for traceability', () => {
      try {
        BLEAddress.create('invalid');
        fail('expected BLEAddress.create to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidBLEAddressError);
        expect((error as Error).message).toContain('invalid');
      }
    });
  });
});
