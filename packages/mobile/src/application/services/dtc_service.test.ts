/** SPEC 0046 — DTC modes 03/07/02 and catalog. Test bytes are generated with encodeDtc (programmatic oracle). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn() }));

import fc from 'fast-check';
import { decodeDtcBytes, encodeDtc, parseDtcResponses, parseFreezeFrameDtc } from '@/core/value_objects/dtc';
import { describeDtc, dtcCatalogSchema, dtcCatalogSize } from '@/infrastructure/dtc_catalog_loader';
import catalogJson from '@/infrastructure/dtc_catalog.json';
import { readDtcReport, mergeUnitDtcs, ASK_A_WORKSHOP_TEXT, FREEZE_FRAME_PIDS, type DtcReport, type ObdRequester } from './dtc_service';
import type { UnitDtcResult } from './unit_dtc_service';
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
    expect(req.sent.length).toBe(4 + FREEZE_FRAME_PIDS.length); // 03, 07, 0A (SPEC 0063), 02 02 + freeze frame PIDs
  });

  it('without DTCs it does not ask for freeze frame; NO DATA on 07 is not an error', async () => {
    const req = fakeRequester({ '03': [Buffer.from([0x43, 0x00])] });
    const report = await readDtcReport(req);
    expect(report).toEqual({ dtcs: [], freezeFrame: null, errors: [] });
    expect(req.sent).toEqual(['03', '07', '0a']);
  });

  describe('mode 0A (SPEC 0063 RF6)', () => {
    const base = { '03': [Buffer.from([0x43, 0x01, ...bytesOf('P0301')])], '07': [Buffer.from([0x47, 0x00])] };
    it('NRC 0x11 or NO DATA on 0A leaves the report unchanged (AC5)', async () => {
      const without = await readDtcReport(fakeRequester({ ...base }));
      const nrc = await readDtcReport(fakeRequester({ ...base, '0a': [Buffer.from([0x7f, 0x0a, 0x11])] }));
      expect(nrc).toEqual(without);
      expect(nrc.errors).toEqual([]);
      expect(nrc.dtcs.some((d) => d.permanent)).toBe(false);
    });
    it('an unreadable 0A answer is silent too', async () => {
      const r = await readDtcReport(fakeRequester({ ...base, '0a': [Buffer.from([0x43, 0x00])] }));
      expect(r.errors).toEqual([]);
    });
    it('marks a 03 code permanent and adds a permanent-only code as stored', async () => {
      const r = await readDtcReport(fakeRequester({ ...base, '0a': [Buffer.from([0x4a, 0x02, ...bytesOf('P0301', 'P0420')])] }));
      expect(r.dtcs.map((d) => [d.code, d.status, d.permanent ?? false])).toEqual([
        ['P0301', 'stored', true],
        ['P0420', 'stored', true]
      ]);
    });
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

describe('mergeUnitDtcs (SPEC 0063 RF4)', () => {
  const obd: DtcReport = {
    dtcs: [{ ...describeDtc(decodeDtcBytes(...encodeDtc('P0301'))), status: 'stored', ecu: '7E8' }],
    freezeFrame: null,
    errors: []
  };
  const units: UnitDtcResult[] = [
    { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [{ code: 'P0301-00', saeCode: 'P0301', statusByte: 0x09 }, { code: 'P0420-00', saeCode: 'P0420', statusByte: 0x04 }] },
    { ecu: '714', unitName: 'Cuadro de instrumentos', outcome: 'ok', dtcs: [{ code: 'B1234-1B', saeCode: 'B1234', statusByte: 0x09, extendedHex: '5906' }, { code: 'U0155-00', saeCode: 'U0155', statusByte: 0x24 }] },
    { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] }
  ];

  it('adds unit DTCs with source, unit name and UDS code; skips the engine code already in 03/07', () => {
    const r = mergeUnitDtcs(obd, units, null);
    expect(r.dtcs.map((d) => [d.code, d.status, d.source ?? 'obd', d.unitName ?? null, d.udsCode ?? null])).toEqual([
      ['P0301', 'stored', 'obd', null, null],
      ['P0420', 'pending', 'uds', 'Motor', 'P0420-00'],
      ['B1234', 'stored', 'uds', 'Cuadro de instrumentos', 'B1234-1B'],
      ['U0155', 'pending', 'uds', 'Cuadro de instrumentos', 'U0155-00']
    ]);
    expect(r.units).toBe(units);
    expect(r.monitors).toBeNull();
  });

  it('B/C codes get «Consulta el código con un taller»; P/U codes the catalog text', () => {
    const r = mergeUnitDtcs(obd, units, []);
    const b = r.dtcs.find((d) => d.code === 'B1234');
    expect(b).toMatchObject({ description: ASK_A_WORKSHOP_TEXT, severity: 'unknown', extendedHex: '5906', udsStatus: 0x09 });
    const u = r.dtcs.find((d) => d.code === 'U0155');
    expect(u?.description).toBe(describeDtc(decodeDtcBytes(...encodeDtc('U0155'))).description);
  });

  it('an engine UDS code is not dropped because another ECU (7E9) reports it in OBD', () => {
    const tcm: DtcReport = { ...obd, dtcs: [{ ...obd.dtcs[0], code: 'P0420', ecu: '7E9' }] };
    const r = mergeUnitDtcs(tcm, [units[0]], null);
    expect(r.dtcs.filter((d) => d.code === 'P0420').map((d) => d.source ?? 'obd')).toEqual(['obd', 'uds']);
  });

  it('a gateway unit reporting the same SAE code as the engine is kept (different unit)', () => {
    const r = mergeUnitDtcs(obd, [{ ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [{ code: 'P0301-00', saeCode: 'P0301', statusByte: 0x08 }] }], null);
    expect(r.dtcs).toHaveLength(2);
  });
});
