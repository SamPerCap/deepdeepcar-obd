import { UDSResponse } from '@/core/value_objects/uds_response';
import { ProtocolError } from '@/core/exceptions/protocol_error';

describe('UDSResponse (Value Object, design D11)', () => {
  describe('positive response', () => {
    it('CA1: parses [0x50, 0x03] as a positive response with serviceId 0x50', () => {
      const response = UDSResponse.parse(Buffer.from([0x50, 0x03]));

      expect(response.serviceId).toBe(0x50);
      expect(response.isNegative).toBe(false);
      expect(response.requestedServiceId).toBeNull();
      expect(response.errorCode).toBeNull();
    });

    it('CA2: parses [0x62, 0x00, 0x93, 0x18] with dataBytes = everything after serviceId', () => {
      const response = UDSResponse.parse(Buffer.from([0x62, 0x00, 0x93, 0x18]));

      expect(response.serviceId).toBe(0x62);
      expect(response.isNegative).toBe(false);
      expect(response.dataBytes.equals(Buffer.from([0x00, 0x93, 0x18]))).toBe(true);
    });
  });

  describe('negative response (7F)', () => {
    it('CA4: parses [0x7F, 0x22, 0x31] as negative with requestedServiceId 0x22 and errorCode 0x31', () => {
      const response = UDSResponse.parse(Buffer.from([0x7f, 0x22, 0x31]));

      expect(response.isNegative).toBe(true);
      expect(response.serviceId).toBe(0x7f);
      expect(response.requestedServiceId).toBe(0x22);
      expect(response.errorCode).toBe(0x31);
      expect(response.dataBytes.equals(Buffer.alloc(0))).toBe(true);
    });

    it('does not throw for a well-formed negative response (it is a valid VO state)', () => {
      expect(() => UDSResponse.parse(Buffer.from([0x7f, 0x22, 0x31]))).not.toThrow();
    });

    it('throws ProtocolError for a malformed negative response shorter than 3 bytes', () => {
      expect(() => UDSResponse.parse(Buffer.from([0x7f, 0x22]))).toThrow(ProtocolError);
    });
  });

  describe('invalid input', () => {
    it('CA4: throws ProtocolError for an empty buffer', () => {
      expect(() => UDSResponse.parse(Buffer.alloc(0))).toThrow(ProtocolError);
    });

    it('throws ProtocolError for a null/undefined raw buffer', () => {
      // @ts-expect-error - deliberately testing runtime guard
      expect(() => UDSResponse.parse(null)).toThrow(ProtocolError);
      // @ts-expect-error - deliberately testing runtime guard
      expect(() => UDSResponse.parse(undefined)).toThrow(ProtocolError);
    });
  });
});
