/**
 * Auditoría P1-1 — respuestas con cabeceras CAN (ATH1, ATS0) de varias ECU.
 * Las líneas de entrada se generan desde los bytes con un codificador ISO-TP
 * propio del test (§14: oráculo programático, nada escrito a mano).
 */
import fc from 'fast-check';
import { parseElm327Messages, splitElm327Responses } from '@/infrastructure/ble/elm327_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const h = (bytes: number[]): string => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
const pad = (bytes: number[]): number[] => [...bytes, ...Array(Math.max(0, 8 - bytes.length)).fill(0xaa)];

/** Codificador ISO-TP 11 bit tal como lo imprime un ELM327 con ATH1/ATS0 (relleno 0xAA). */
function frames(canId: string, payload: number[]): string[] {
  if (payload.length <= 7) return [canId + h(pad([payload.length, ...payload]))];
  const out = [canId + h([0x10 | (payload.length >> 8), payload.length & 0xff, ...payload.slice(0, 6)])];
  for (let i = 6, n = 1; i < payload.length; i += 7, n++) out.push(canId + h(pad([0x20 | (n % 16), ...payload.slice(i, i + 7)])));
  return out;
}

describe('parseElm327Messages — cabeceras CAN (P1-1)', () => {
  it('trama simple de 7E8: devuelve la ECU y recorta el relleno', () => {
    const text = frames('7E8', [0x41, 0x0c, 0x1a, 0xf8]).join('\r') + '\r\r>';
    expect(parseElm327Messages(text)).toEqual([{ ecu: '7E8', data: Buffer.from([0x41, 0x0c, 0x1a, 0xf8]) }]);
  });

  it('dos ECU responden a 7DF: un mensaje por ECU, motor (7E8) primero aunque llegue segundo', () => {
    const tcm = [0x41, 0x00, 0x80, 0x00, 0x00, 0x00];
    const ecm = [0x41, 0x00, 0xbe, 0x3f, 0xa8, 0x13];
    const text = [...frames('7E9', tcm), ...frames('7E8', ecm)].join('\r') + '\r>';
    const out = parseElm327Messages(text);
    expect(out.map((m) => m.ecu)).toEqual(['7E8', '7E9']);
    expect(out[0].data).toEqual(Buffer.from(ecm));
    expect(out[1].data).toEqual(Buffer.from(tcm));
  });

  it('multi-frame entrelazado de dos ECU se reensambla por CAN-ID', () => {
    const vinA = [0x49, 0x02, 0x01, ...Buffer.from('ZZZSYNTHETC000001', 'ascii')];
    const dtcs = [0x43, 0x04, 0x07, 0x00, 0x07, 0x01, 0x07, 0x02, 0x07, 0x03];
    const a = frames('7E8', vinA);
    const b = frames('7E9', dtcs);
    const interleaved = [a[0], b[0], a[1], b[1], ...a.slice(2)];
    const out = parseElm327Messages(interleaved.join('\r') + '\r>');
    expect(out).toEqual([
      { ecu: '7E8', data: Buffer.from(vinA) },
      { ecu: '7E9', data: Buffer.from(dtcs) }
    ]);
  });

  it('propiedad: cualquier conjunto de payloads de ECU distintas sobrevive formato → parseo', () => {
    const ecuIds = ['7E8', '7E9', '7EA', '7EB'];
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 0, max: 3 }), { minLength: 1, maxLength: 4 }),
        fc.array(fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 1, maxLength: 40 }), { minLength: 4, maxLength: 4 }),
        (ids, payloads) => {
          const lines = ids.flatMap((i) => frames(ecuIds[i], payloads[i]));
          const out = parseElm327Messages(lines.join('\r') + '\r>');
          const expected = [...ids].sort((x, y) => x - y).map((i) => ({ ecu: ecuIds[i], data: Buffer.from(payloads[i]) }));
          expect(out).toEqual(expected);
        }
      )
    );
  });

  it('respuesta sin cabeceras (ATH0, traza antigua): ecu null y mismo resultado que splitElm327Responses', () => {
    const text = '410C1AF8\r\r>';
    expect(parseElm327Messages(text)).toEqual(splitElm327Responses(text).map((data) => ({ ecu: null, data })));
  });

  it('el TesterPresent sin cabecera (7E00) no se confunde con un CAN-ID', () => {
    expect(parseElm327Messages('7E00\r>')).toEqual([{ ecu: null, data: Buffer.from([0x7e, 0x00]) }]);
  });

  it('multi-frame incompleto con cabeceras lanza Elm327Error', () => {
    const f = frames('7E8', Array.from({ length: 20 }, (_, i) => i));
    expect(() => parseElm327Messages(f.slice(0, 2).join('\r') + '\r>')).toThrow(Elm327Error);
  });

  it('los tokens de error siguen ganando (NO DATA)', () => {
    expect(() => parseElm327Messages('NO DATA\r>')).toThrow(/NO DATA/);
  });
});
