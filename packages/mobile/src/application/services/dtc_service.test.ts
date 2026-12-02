/** SPEC 0046 — DTC modos 03/07/02 y catálogo. Los bytes de prueba se generan con encodeDtc (oráculo programático). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn() }));

import fc from 'fast-check';
import { decodeDtcBytes, encodeDtc, parseDtcResponses, parseFreezeFrameDtc } from '@/core/value_objects/dtc';
import { describeDtc, dtcCatalogSchema, dtcCatalogSize } from '@/infrastructure/dtc_catalog_loader';
import catalogJson from '@/infrastructure/dtc_catalog.json';
import { readDtcReport, FREEZE_FRAME_PIDS, type ObdRequester } from './dtc_service';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const bytesOf = (...codes: string[]): number[] => codes.flatMap((c) => encodeDtc(c));

describe('decodeDtcBytes / encodeDtc', () => {
  it('round-trip para todo par de bytes (fast-check)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (a, b) => {
        expect(encodeDtc(decodeDtcBytes(a, b).code)).toEqual([a, b]);
      })
    );
  });

  it('ejemplos de la norma: 0x0301 → P0301, 0x4123 → C0123, 0xC100 → U0100, 0x1234 → P1234', () => {
    expect(decodeDtcBytes(0x03, 0x01).code).toBe('P0301');
    expect(decodeDtcBytes(0x41, 0x23).code).toBe('C0123');
    expect(decodeDtcBytes(0xc1, 0x00).code).toBe('U0100');
    expect(decodeDtcBytes(0x12, 0x34)).toMatchObject({ code: 'P1234', generic: false });
  });

  it('genérico vs fabricante', () => {
    const g = (c: string): boolean => decodeDtcBytes(...encodeDtc(c)).generic;
    expect([g('P0420'), g('P2187'), g('P3400'), g('U0100')]).toEqual([true, true, true, true]);
    expect([g('P1234'), g('P3000'), g('B1001'), g('C2001'), g('U3000')]).toEqual([false, false, false, false, false]);
  });
});

describe('parseDtcResponses', () => {
  it('CAN: byte de cuenta, varias ECU, dedup y orden', () => {
    const ecu1 = Buffer.from([0x43, 0x02, ...bytesOf('P0301', 'P0420')]);
    const ecu2 = Buffer.from([0x43, 0x01, ...bytesOf('P0301')]);
    expect(parseDtcResponses([ecu1, ecu2], 0x43).map((d) => d.code)).toEqual(['P0301', 'P0420']);
  });

  it('no CAN: tríos de pares con relleno 0000', () => {
    const line = Buffer.from([0x43, ...bytesOf('P0171'), 0, 0, 0, 0]);
    expect(parseDtcResponses([line], 0x43).map((d) => d.code)).toEqual(['P0171']);
  });

  it('sin códigos (CAN `43 00`) → []', () => {
    expect(parseDtcResponses([Buffer.from([0x43, 0x00])], 0x43)).toEqual([]);
  });

  it('SID inesperado lanza', () => {
    expect(() => parseDtcResponses([Buffer.from([0x47, 0x00])], 0x43)).toThrow(/Unexpected DTC/);
  });

  it('freeze frame DTC: 0000 → null', () => {
    expect(parseFreezeFrameDtc(Buffer.from([0x42, 0x02, 0x00, 0x00, 0x00]))).toBeNull();
    expect(parseFreezeFrameDtc(Buffer.from([0x42, 0x02, 0x00, ...bytesOf('P0301')]))?.code).toBe('P0301');
  });
});

describe('catálogo DTC', () => {
  it('valida con zod y tiene entradas', () => {
    expect(dtcCatalogSchema.safeParse(catalogJson).success).toBe(true);
    expect(dtcCatalogSize()).toBeGreaterThanOrEqual(60);
  });

  it('conocido vs fallback por subsistema', () => {
    expect(describeDtc(decodeDtcBytes(...encodeDtc('P0301')))).toMatchObject({ known: true, severity: 'high' });
    const unknown = describeDtc(decodeDtcBytes(...encodeDtc('P0399')));
    expect(unknown).toMatchObject({ known: false, severity: 'unknown' });
    expect(unknown.description).toMatch(/encendido/);
    expect(describeDtc(decodeDtcBytes(...encodeDtc('P1500'))).description).toMatch(/fabricante/);
  });
});

/** Requester falso: responde por petición hex; lo no listado → NO DATA. Registra peticiones. */
function fakeRequester(map: Record<string, Buffer[]>): ObdRequester & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    async sendAll(req: Buffer) {
      const key = req.toString('hex');
      sent.push(key);
      const r = map[key];
      if (!r) throw new Elm327Error('ELM327: NO DATA (no response from ECU)');
      return r;
    }
  };
}

describe('readDtcReport', () => {
  it('stored + pending (sin duplicar) + freeze frame; nunca envía modo 04', async () => {
    const req = fakeRequester({
      '03': [Buffer.from([0x43, 0x01, ...bytesOf('P0301')])],
      '07': [Buffer.from([0x47, 0x02, ...bytesOf('P0301', 'P0171')])],
      '020200': [Buffer.from([0x42, 0x02, 0x00, ...bytesOf('P0301')])],
      '020c00': [Buffer.from([0x42, 0x0c, 0x00, 0x1a, 0xf8])]
    });
    const report = await readDtcReport(req);
    expect(report.dtcs.map((d) => [d.code, d.status])).toEqual([
      ['P0301', 'stored'],
      ['P0171', 'pending']
    ]);
    expect(report.freezeFrame?.dtc?.code).toBe('P0301');
    expect(report.freezeFrame?.values).toEqual([{ pid: 0x0c, data: Buffer.from([0x1a, 0xf8]) }]);
    expect(req.sent.every((s) => !s.startsWith('04'))).toBe(true);
    expect(req.sent.length).toBe(3 + FREEZE_FRAME_PIDS.length);
  });

  it('sin DTC no pide freeze frame; NO DATA en 07 no es error', async () => {
    const req = fakeRequester({ '03': [Buffer.from([0x43, 0x00])] });
    const report = await readDtcReport(req);
    expect(report).toEqual({ dtcs: [], freezeFrame: null, errors: [] });
    expect(req.sent).toEqual(['03', '07']);
  });

  it('un modo que falla con otro error queda en errors, el resto sigue', async () => {
    const req: ObdRequester = {
      async sendAll(r) {
        if (r[0] === 0x03) throw new Elm327Error('ELM327: CAN ERROR');
        throw new Elm327Error('ELM327: NO DATA (no response from ECU)');
      }
    };
    const report = await readDtcReport(req);
    expect(report.errors).toEqual([{ mode: '03', error: 'ELM327: CAN ERROR' }]);
  });
});
