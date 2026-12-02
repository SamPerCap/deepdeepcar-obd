/** SPEC 0045 — property tests del parser ELM327 (fast-check). Los oráculos son el payload generado. */
import fc from 'fast-check';
import { decodeElm327ToUds, splitElm327Responses } from './elm327_codec';
import { Elm327Error } from './elm327_errors';
import demoTrace from '../../../assets/traces/demo_gasolina.json';

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex').toUpperCase();

/** Separador entre bytes: nada, espacio(s) o tab. */
const sep = fc.constantFrom('', ' ', '  ', '\t');
/** Basura BLE que un clon puede intercalar: bytes de control (nunca CR/LF/prompt). */
const control = fc.constantFrom('', '\x00', '\x07', '\x1b', '\x7f');
const prefix = fc.constantFrom('', 'SEARCHING...\r', 'SEARCHING...', 'BUS INIT...\r', '\r', '\n\r');

function spaced(hex: string, s: string, junk: string): string {
  return (hex.match(/../g) ?? []).join(s) + junk;
}

describe('splitElm327Responses — property tests (SPEC 0045)', () => {
  it('CA1: single frame 1-7 bytes con espacios, ruido y control se decodifica igual', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 1, maxLength: 7 }), sep, control, prefix, (bytes, s, junk, pre) => {
        const text = `${pre}${spaced(toHex(bytes), s, junk)}\r\r>`;
        expect(decodeElm327ToUds(text).equals(Buffer.from(bytes))).toBe(true);
      })
    );
  });

  it('CA2: multi-frame ISO-TP 7-80 bytes se reensambla', () => {
    fc.assert(
      fc.property(fc.uint8Array({ minLength: 7, maxLength: 80 }), sep, (bytes, s) => {
        const hex = toHex(bytes);
        // ELM327 (ATH0): cabecera de longitud en 3 hex, luego frames "N:" de 6 bytes (FF) y 7 bytes (CF), índice 0-F.
        const chunks: string[] = [hex.slice(0, 12)];
        for (let i = 12; i < hex.length; i += 14) chunks.push(hex.slice(i, i + 14));
        const lines = chunks.map((c, i) => `${(i % 16).toString(16).toUpperCase()}:${s}${spaced(c, s, '')}`);
        const text = `${bytes.length.toString(16).toUpperCase().padStart(3, '0')}\r${lines.join('\r')}\r\r>`;
        expect(decodeElm327ToUds(text).equals(Buffer.from(bytes))).toBe(true);
      })
    );
  });

  it('CA3: cualquier string devuelve Buffer[] no vacío o lanza Elm327Error, nunca otra cosa', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' }), fc.hexaString()), (text) => {
        try {
          const out = splitElm327Responses(text);
          expect(out.length).toBeGreaterThan(0);
        } catch (error) {
          expect(error).toBeInstanceOf(Elm327Error);
        }
      }),
      { numRuns: 500 }
    );
  });
});

describe('splitElm327Responses — casos límite (SPEC 0045)', () => {
  it('CA4: multi-frame truncado lanza Elm327Error', () => {
    expect(() => decodeElm327ToUds('014\r0:490201565353\r>')).toThrow(/incomplete multi-frame/);
  });

  it('CA5: dos ECU → dos respuestas; decode devuelve la primera', () => {
    const out = splitElm327Responses('4100BE3EB813\r4100983B8011\r\r>');
    expect(out.map((b) => b.toString('hex'))).toEqual(['4100be3eb813', '4100983b8011']);
    expect(decodeElm327ToUds('4100BE3EB813\r4100983B8011\r\r>').toString('hex')).toBe('4100be3eb813');
  });

  it('VIN multi-frame real (modo 09 02, 20 bytes)', () => {
    const text = '014\r0: 49 02 01 57 56 57\r1: 5A 5A 5A 31 4B 5A 41\r2: 4D 37 30 30 30 30 30\r\r>';
    const out = decodeElm327ToUds(text);
    expect(out.length).toBe(0x14);
    expect(out.subarray(3).toString('ascii')).toBe('WVWZZZ1KZAM700000');
  });

  it('tokens de error siguen lanzando Elm327Error', () => {
    for (const t of ['NO DATA\r>', 'CAN ERROR\r>', '?\r>', 'SEARCHING...\rUNABLE TO CONNECT\r>']) {
      expect(() => decodeElm327ToUds(t)).toThrow(Elm327Error);
    }
  });

  it('CA6: todos los rx de la traza demo 0044 se decodifican o lanzan Elm327Error', () => {
    const rx = (demoTrace as { frames: Array<{ dir: string; hex: string }> }).frames.filter((f) => f.dir === 'rx');
    expect(rx.length).toBeGreaterThan(0);
    let decoded = 0;
    for (const f of rx) {
      try {
        splitElm327Responses(Buffer.from(f.hex, 'hex').toString('latin1'));
        decoded++;
      } catch (error) {
        expect(error).toBeInstanceOf(Elm327Error);
      }
    }
    expect(decoded).toBeGreaterThan(rx.length / 2);
  });
});
