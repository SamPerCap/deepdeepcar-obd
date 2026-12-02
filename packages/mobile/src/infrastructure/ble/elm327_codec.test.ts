/**
 * Copia mobile del codec ELM327 (verbatim del backend, SPEC 0024). El backend
 * tiene la suite canónica; aquí se blinda en el paquete que REALMENTE corre en
 * el dispositivo el caso que falló en hardware real: el ELM327 antepone
 * "SEARCHING..." mientras auto-detecta el protocolo del bus en el primer comando.
 */
import { decodeElm327ToUds, isStatusEcho } from '@/infrastructure/ble/elm327_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

describe('decodeElm327ToUds — ruido informativo del ELM327 (fix hardware real)', () => {
  it('descarta "SEARCHING..." y parsea la respuesta UDS real del Vgate', () => {
    // Respuesta capturada en el coche: openSession -> "SEARCHING... 5003001E01E0 >".
    const res = decodeElm327ToUds('SEARCHING... 5003001E01E0\r>');
    expect(res.equals(Buffer.from([0x50, 0x03, 0x00, 0x1e, 0x01, 0xe0]))).toBe(true);
  });

  it('sigue lanzando en respuestas realmente no-hex', () => {
    expect(() => decodeElm327ToUds('6Z00\r>')).toThrow(Elm327Error);
  });

  it('sigue detectando NO DATA como error', () => {
    expect(() => decodeElm327ToUds('NO DATA\r>')).toThrow(Elm327Error);
  });
});

describe('isStatusEcho() (SPEC 0037 — backstop de resync en send())', () => {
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
