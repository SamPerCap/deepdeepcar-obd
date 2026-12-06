/**
 * Audit P1-1 - responses with CAN headers (ATH1, ATS0) from several ECUs.
 * The input lines are generated from the bytes with the test's own
 * ISO-TP encoder (§14: programmatic oracle, nothing hand-written).
 */
import fc from 'fast-check';
import { parseElm327Messages, splitElm327Responses } from '@/infrastructure/ble/elm327_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const h = (bytes: number[]): string => bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
const pad = (bytes: number[]): number[] => [...bytes, ...Array(Math.max(0, 8 - bytes.length)).fill(0xaa)];

/** 11-bit ISO-TP encoder as printed by an ELM327 with ATH1/ATS0 (0xAA padding). */
function frames(canId: string, payload: number[]): string[] {
  if (payload.length <= 7) return [canId + h(pad([payload.length, ...payload]))];
  const out = [canId + h([0x10 | (payload.length >> 8), payload.length & 0xff, ...payload.slice(0, 6)])];
  for (let i = 6, n = 1; i < payload.length; i += 7, n++) out.push(canId + h(pad([0x20 | (n % 16), ...payload.slice(i, i + 7)])));
  return out;
}

describe('parseElm327Messages — cabeceras CAN (P1-1)', () => {
  it('single frame from 7E8: returns the ECU and trims the padding', () => {
    const text = frames('7E8', [0x41, 0x0c, 0x1a, 0xf8]).join('\r') + '\r\r>';
    expect(parseElm327Messages(text)).toEqual([{ ecu: '7E8', data: Buffer.from([0x41, 0x0c, 0x1a, 0xf8]) }]);
  });

  it('two ECUs answer 7DF: one message per ECU, engine (7E8) first even if it arrives second', () => {
    const tcm = [0x41, 0x00, 0x80, 0x00, 0x00, 0x00];
    const ecm = [0x41, 0x00, 0xbe, 0x3f, 0xa8, 0x13];
    const text = [...frames('7E9', tcm), ...frames('7E8', ecm)].join('\r') + '\r>';
    const out = parseElm327Messages(text);
    expect(out.map((m) => m.ecu)).toEqual(['7E8', '7E9']);
    expect(out[0].data).toEqual(Buffer.from(ecm));
    expect(out[1].data).toEqual(Buffer.from(tcm));
  });

  it('interleaved multi-frame from two ECUs is reassembled by CAN-ID', () => {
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

  it('response without headers (ATH0, old trace): ecu null and same result as splitElm327Responses', () => {
    const text = '410C1AF8\r\r>';
    expect(parseElm327Messages(text)).toEqual(splitElm327Responses(text).map((data) => ({ ecu: null, data })));
  });

  it('a headerless TesterPresent (7E00) is not mistaken for a CAN-ID', () => {
    expect(parseElm327Messages('7E00\r>')).toEqual([{ ecu: null, data: Buffer.from([0x7e, 0x00]) }]);
  });

  it('incomplete multi-frame with headers throws Elm327Error', () => {
    const f = frames('7E8', Array.from({ length: 20 }, (_, i) => i));
    expect(() => parseElm327Messages(f.slice(0, 2).join('\r') + '\r>')).toThrow(Elm327Error);
  });

  it('error tokens still win (NO DATA)', () => {
    expect(() => parseElm327Messages('NO DATA\r>')).toThrow(/NO DATA/);
  });
});

describe('parseElm327Messages — gateway-routed unit ids (SPEC 0061)', () => {
  it('keeps the 11-bit CAN-ID of non-7Ex responses (77E, 7B0) and reassembles their ISO-TP', () => {
    expect(parseElm327Messages('77E027E00AAAAAAAAAA\r\r>')).toEqual([{ ecu: '77E', data: Buffer.from([0x7e, 0x00]) }]);
    expect(parseElm327Messages('7B0100A62F187354631\r7B02130393230AAAAAA\r\r>')).toEqual([
      { ecu: '7B0', data: Buffer.from('62F187' + Buffer.from('5F10920', 'ascii').toString('hex'), 'hex') }
    ]);
  });

  it('a headerless line is never mistaken for a 3-hex header (even length vs odd)', () => {
    expect(parseElm327Messages('7F2231\r\r>')).toEqual([{ ecu: null, data: Buffer.from([0x7f, 0x22, 0x31]) }]);
    expect(parseElm327Messages('62F1974B4F4D42\r\r>')).toEqual([{ ecu: null, data: Buffer.from('62F1974B4F4D42', 'hex') }]);
  });
});
