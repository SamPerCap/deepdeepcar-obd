/**
 * Mobile copy of the ELM327 codec (verbatim from the backend, SPEC 0024). The backend
 * has the canonical suite; here, in the package that ACTUALLY runs on
 * the device, the case that failed on real hardware is locked in: the ELM327 prepends
 * "SEARCHING..." while it auto-detects the bus protocol on the first command.
 */
import { decodeElm327ToUds, isStatusEcho } from '@/infrastructure/ble/elm327_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

describe('decodeElm327ToUds — ELM327 informational noise (real hardware fix)', () => {
  it('discards "SEARCHING..." and parses the real UDS response from the Vgate', () => {
    // Response captured in the car: openSession -> "SEARCHING... 5003001E01E0 >".
    const res = decodeElm327ToUds('SEARCHING... 5003001E01E0\r>');
    expect(res.equals(Buffer.from([0x50, 0x03, 0x00, 0x1e, 0x01, 0xe0]))).toBe(true);
  });

  it('still throws on truly non-hex responses', () => {
    expect(() => decodeElm327ToUds('6Z00\r>')).toThrow(Elm327Error);
  });

  it('still detects NO DATA as an error', () => {
    expect(() => decodeElm327ToUds('NO DATA\r>')).toThrow(Elm327Error);
  });
});

describe('isStatusEcho() (SPEC 0037 — resync backstop in send())', () => {
  it.each([
    ['OK\r>', true],
    ['OK', true],
    ['5003\r>', false],
    ['7F 22 31\r>', false],
    ['', false],
    ['CAN ERROR\r>', false],
    ['62 00 93 18\r>', false]
  ])('isStatusEcho(%j) -> %p', (text, expected) => {
    expect(isStatusEcho(text)).toBe(expected);
  });
});
