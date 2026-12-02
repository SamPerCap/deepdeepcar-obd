import {
  encodeUdsToElm327,
  decodeElm327ToUds
} from '@/infrastructure/ble/elm327_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

/**
 * Unit tests for the pure ELM327 codec (SPEC 0011, §3 / §6.1).
 * encodeUdsToElm327: raw UDS bytes -> uppercase, zero-padded, CR-terminated
 * ASCII-hex request line (no 'AT' prefix, no separators).
 * decodeElm327ToUds: ELM327 wire text -> raw UDS bytes. Negative UDS
 * responses (7F xx xx) are valid data and must round-trip without throwing;
 * only adapter error tokens (NO DATA, ?, ...) throw Elm327Error.
 */
describe('elm327_codec (SPEC 0011)', () => {
  describe('encodeUdsToElm327 (§6.1 encode)', () => {
    it('encodes [0x22,0x00,0x93] -> "220093\\r"', () => {
      expect(encodeUdsToElm327(Buffer.from([0x22, 0x00, 0x93]))).toBe('220093\r');
    });

    it('encodes [0x10,0x03] -> "1003\\r"', () => {
      expect(encodeUdsToElm327(Buffer.from([0x10, 0x03]))).toBe('1003\r');
    });

    it('encodes [0x10,0x01] -> "1001\\r"', () => {
      expect(encodeUdsToElm327(Buffer.from([0x10, 0x01]))).toBe('1001\r');
    });

    it('encodes [0x0a,0xff] -> "0AFF\\r" (uppercase, zero-padded)', () => {
      expect(encodeUdsToElm327(Buffer.from([0x0a, 0xff]))).toBe('0AFF\r');
    });

    it('throws Elm327Error when raw is empty', () => {
      expect(() => encodeUdsToElm327(Buffer.from([]))).toThrow(Elm327Error);
    });
  });

  describe('decodeElm327ToUds (§6.1 decode round-trips)', () => {
    it('decodes "62 00 93 18\\r>" (spaced) -> [0x62,0x00,0x93,0x18]', () => {
      const res = decodeElm327ToUds('62 00 93 18\r>');
      expect(res.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
    });

    it('decodes "62009318\\r>" (unspaced) -> same bytes', () => {
      const res = decodeElm327ToUds('62009318\r>');
      expect(res.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
    });

    it('decodes "5003\\r>" -> [0x50,0x03]', () => {
      const res = decodeElm327ToUds('5003\r>');
      expect(res.equals(Buffer.from([0x50, 0x03]))).toBe(true);
    });

    it('decodes "50 01\\r\\r>" (double CR) -> [0x50,0x01]', () => {
      const res = decodeElm327ToUds('50 01\r\r>');
      expect(res.equals(Buffer.from([0x50, 0x01]))).toBe(true);
    });

    it('decodes "7F 22 31\\r>" (negative UDS response) -> [0x7f,0x22,0x31], does NOT throw', () => {
      const res = decodeElm327ToUds('7F 22 31\r>');
      expect(res.equals(Buffer.from([0x7f, 0x22, 0x31]))).toBe(true);
    });

    it('decodes "62 00 93 18\\r\\n>" (CRLF) -> same bytes', () => {
      const res = decodeElm327ToUds('62 00 93 18\r\n>');
      expect(res.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
    });

    it('decodes lowercase "6200\\r>" -> [0x62,0x00]', () => {
      const res = decodeElm327ToUds('6200\r>');
      expect(res.equals(Buffer.from([0x62, 0x00]))).toBe(true);
    });

    it('strips the "SEARCHING..." protocol-detect notice (real Vgate response on first command)', () => {
      // Caso real del hardware: openSession('extended') -> "SEARCHING... 5003001E01E0 >".
      const res = decodeElm327ToUds('SEARCHING... 5003001E01E0\r>');
      expect(res.equals(Buffer.from([0x50, 0x03, 0x00, 0x1e, 0x01, 0xe0]))).toBe(true);
    });

    it('strips "SEARCHING..." even when the notice is on its own CR-separated line', () => {
      const res = decodeElm327ToUds('SEARCHING...\r62 00 93 18\r>');
      expect(res.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
    });

    it('strips a "BUS INIT..." notice (slow ISO 9141/KWP init) before the hex', () => {
      const res = decodeElm327ToUds('BUS INIT...5003\r>');
      expect(res.equals(Buffer.from([0x50, 0x03]))).toBe(true);
    });
  });

  describe('decodeElm327ToUds error tokens (§6.1 — throw Elm327Error, message contains token)', () => {
    it('throws on "NO DATA\\r>"', () => {
      expect(() => decodeElm327ToUds('NO DATA\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('NO DATA\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('NO DATA');
      }
    });

    it('throws on "UNABLE TO CONNECT\\r>"', () => {
      expect(() => decodeElm327ToUds('UNABLE TO CONNECT\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('UNABLE TO CONNECT\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('UNABLE TO CONNECT');
      }
    });

    it('throws on "CAN ERROR\\r>"', () => {
      expect(() => decodeElm327ToUds('CAN ERROR\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('CAN ERROR\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('CAN ERROR');
      }
    });

    it('throws on "BUFFER FULL\\r>"', () => {
      expect(() => decodeElm327ToUds('BUFFER FULL\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('BUFFER FULL\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('BUFFER FULL');
      }
    });

    it('throws on "STOPPED\\r>"', () => {
      expect(() => decodeElm327ToUds('STOPPED\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('STOPPED\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('STOPPED');
      }
    });

    it('throws on "?\\r>"', () => {
      expect(() => decodeElm327ToUds('?\r>')).toThrow(Elm327Error);
      try {
        decodeElm327ToUds('?\r>');
        fail('expected throw');
      } catch (err) {
        expect(err).toBeInstanceOf(Elm327Error);
        expect((err as Error).message).toContain('?');
      }
    });
  });

  describe('decodeElm327ToUds malformed input (§6.1 — throw Elm327Error)', () => {
    it('throws on empty string ""', () => {
      expect(() => decodeElm327ToUds('')).toThrow(Elm327Error);
    });

    it('throws on ">" (nothing but the prompt terminator)', () => {
      expect(() => decodeElm327ToUds('>')).toThrow(Elm327Error);
    });

    it('throws on "62 00 9\\r>" (odd hex length)', () => {
      expect(() => decodeElm327ToUds('62 00 9\r>')).toThrow(Elm327Error);
    });

    it('throws on "6Z00\\r>" (non-hex character)', () => {
      expect(() => decodeElm327ToUds('6Z00\r>')).toThrow(Elm327Error);
    });
  });
});
