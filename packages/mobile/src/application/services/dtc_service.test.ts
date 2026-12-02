/** SPEC 0046 — DTC modes 03/07/02 and catalog. Test bytes are generated with encodeDtc (programmatic oracle). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn() }));

import fc from 'fast-check';
import { decodeDtcBytes, encodeDtc, parseDtcResponses, parseFreezeFrameDtc } from '@/core/value_objects/dtc';
import { describeDtc, dtcCatalogSchema, dtcCatalogSize } from '@/infrastructure/dtc_catalog_loader';
import catalogJson from '@/infrastructure/dtc_catalog.json';
import { readDtcReport, FREEZE_FRAME_PIDS, type ObdRequester } from './dtc_service';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const bytesOf = (...codes: string[]): number[] => codes.flatMap((c) => encodeDtc(c));

describe('decodeDtcBytes / encodeDtc', () => {
  it('round-trip for every byte pair (fast-check)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 255 }), fc.integer({ min: 0, max: 255 }), (a, b) => {
        expect(encodeDtc(decodeDtcBytes(a, b).code)).toEqual([a, b]);
      })
    );
  });

  it('examples from the standard: 0x0301 → P0301, 0x4123 → C0123, 0xC100 → U0100, 0x1234 → P1234', () => {
    expect(decodeDtcBytes(0x03, 0x01).code).toBe('P0301');
    expect(decodeDtcBytes(0x41, 0x23).code).toBe('C0123');
    expect(decodeDtcBytes(0xc1, 0x00).code).toBe('U0100');
    expect(decodeDtcBytes(0x12, 0x34)).toMatchObject({ code: 'P1234', generic: false });
  });

  it('generic vs manufacturer', () => {
    const g = (c: string): boolean => decodeDtcBytes(...encodeDtc(c)).generic;
    expect([g('P0420'), g('P2187'), g('P3400'), g('U0100')]).toEqual([true, true, true, true]);
    expect([g('P1234'), g('P3000'), g('B1001'), g('C2001'), g('U3000')]).toEqual([false, false, false, false, false]);
  });
});

describe('parseDtcResponses', () => {
  it('CAN: count byte, several ECUs, dedup and ordering', () => {
    const ecu1 = Buffer.from([0x43, 0x02, ...bytesOf('P0301', 'P0420')]);
    const ecu2 = Buffer.from([0x43, 0x01, ...bytesOf('P0301')]);
    expect(parseDtcResponses([ecu1, ecu2], 0x43).map((d) => d.code)).toEqual(['P0301', 'P0420']);
  });

  it('non-CAN: triplets of pairs with 0000 padding', () => {
    const line = Buffer.from([0x43, ...bytesOf('P0171'), 0, 0, 0, 0]);
    expect(parseDtcResponses([line], 0x43).map((d) => d.code)).toEqual(['P0171']);
  });

  it('no codes (CAN `43 00`) → []', () => {
    expect(parseDtcResponses([Buffer.from([0x43, 0x00])], 0x43)).toEqual([]);
  });

  it('unexpected SID throws', () => {
    expect(() => parseDtcResponses([Buffer.from([0x47, 0x00])], 0x43)).toThrow(/Unexpected DTC/);
  });

  it('freeze frame DTC: 0000 → null', () => {
    expect(parseFreezeFrameDtc(Buffer.from([0x42, 0x02, 0x00, 0x00, 0x00]))).toBeNull();
    expect(parseFreezeFrameDtc(Buffer.from([0x42, 0x02, 0x00, ...bytesOf('P0301')]))?.code).toBe('P0301');
  });
});

describe('DTC catalog', () => {
  it('validates with zod and has entries', () => {
    expect(dtcCatalogSchema.safeParse(catalogJson).success).toBe(true);
    expect(dtcCatalogSize()).toBeGreaterThanOrEqual(60);
  });

  it('known vs fallback by subsystem', () => {
    expect(describeDtc(decodeDtcBytes(...encodeDtc('P0301')))).toMatchObject({ known: true, severity: 'high' });
    const unknown = describeDtc(decodeDtcBytes(...encodeDtc('P0399')));
    expect(unknown).toMatchObject({ known: false, severity: 'unknown' });
    expect(unknown.description).toMatch(/encendido/);
    expect(describeDtc(decodeDtcBytes(...encodeDtc('P1500'))).description).toMatch(/fabricante/);
  });
});

/** Fake requester: answers by hex request; anything not listed → NO DATA. Records requests. */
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
  it('stored + pending (without duplicates) + freeze frame; never sends mode 04', async () => {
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

  it('without DTCs it does not ask for freeze frame; NO DATA on 07 is not an error', async () => {
    const req = fakeRequester({ '03': [Buffer.from([0x43, 0x00])] });
    const report = await readDtcReport(req);
    expect(report).toEqual({ dtcs: [], freezeFrame: null, errors: [] });
    expect(req.sent).toEqual(['03', '07']);
  });

  it('a mode failing with another error ends up in errors, the rest continues', async () => {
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
