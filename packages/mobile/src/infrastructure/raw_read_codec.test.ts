/**
 * SPEC 0033 (§6.1) — raw_read_codec.ts: pure codec for OBD-II Mode 01 requests
 * and UDS 0x22 raw reads. Fixtures/oracles verified programmatically in the
 * contract (§5). No IO, no mocks needed — direct Buffer-in/Buffer-out.
 */
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import {
  buildMode01Request,
  buildUdsReadRequest,
  parseMode01Response,
  didToBytes,
  parseUdsReadResponse
} from './raw_read_codec';

describe('raw_read_codec (SPEC 0033)', () => {
  describe('buildMode01Request / buildUdsReadRequest', () => {
    it('construye [0x01, pid] y [0x22, hi, lo]', () => {
      expect([...buildMode01Request(0x0c)]).toEqual([0x01, 0x0c]);
      expect([...buildUdsReadRequest(0xab, 0xcd)]).toEqual([0x22, 0xab, 0xcd]);
    });
  });

  describe('parseMode01Response', () => {
    it('devuelve los data bytes de una respuesta válida', () => {
      expect([...parseMode01Response(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]), 0x0c)]).toEqual([0x1a, 0xf8]);
    });

    it('lanza ProtocolError con eco de PID distinto', () => {
      expect(() => parseMode01Response(Buffer.from([0x41, 0x0b, 0x12]), 0x0c)).toThrow(ProtocolError);
    });

    it('lanza ProtocolError con longitud corta (sin data bytes)', () => {
      expect(() => parseMode01Response(Buffer.from([0x41, 0x0c]), 0x0c)).toThrow(ProtocolError);
    });

    it('lanza ProtocolError con servicio no-41 (negativa 7F)', () => {
      expect(() => parseMode01Response(Buffer.from([0x7f, 0x01, 0x12]), 0x0c)).toThrow(ProtocolError);
    });
  });

  describe('didToBytes', () => {
    it('convierte el hex4 a sus dos bytes', () => {
      expect(didToBytes('ABCD')).toEqual([0xab, 0xcd]);
      expect(didToBytes('0091')).toEqual([0x00, 0x91]);
    });
  });

  describe('parseUdsReadResponse', () => {
    it('devuelve el payload de una respuesta 0x62 con eco correcto', () => {
      expect([...parseUdsReadResponse(Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02]), 0xab, 0xcd)]).toEqual([
        0x01, 0x02
      ]);
    });

    it('lanza UDSNegativeResponseError con NRC en una 7F', () => {
      expect.assertions(2);
      try {
        parseUdsReadResponse(Buffer.from([0x7f, 0x22, 0x31]), 0xab, 0xcd);
      } catch (err) {
        expect(err).toBeInstanceOf(UDSNegativeResponseError);
        expect((err as UDSNegativeResponseError).errorCode).toBe(0x31);
      }
    });

    it('lanza ProtocolError con eco de DID distinto', () => {
      expect(() => parseUdsReadResponse(Buffer.from([0x62, 0x00, 0x93, 0x18]), 0xab, 0xcd)).toThrow(ProtocolError);
    });

    it('lanza ProtocolError sin payload (62 AB CD)', () => {
      expect(() => parseUdsReadResponse(Buffer.from([0x62, 0xab, 0xcd]), 0xab, 0xcd)).toThrow(ProtocolError);
    });
  });
});
