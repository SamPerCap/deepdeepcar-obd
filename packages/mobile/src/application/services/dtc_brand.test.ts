import { mergeUnitDtcs, readDtcReport, ASK_A_WORKSHOP_TEXT, type DtcReport, type ObdRequester } from './dtc_service';
import { importedDtcCodes } from '@/infrastructure/dtc_imported_catalog';
import { decodeDtcBytes, encodeDtc } from '@/core/value_objects/dtc';

const VAG_P = importedDtcCodes('vag').find((c) => c.startsWith('P1'))!;
const VAG_B = importedDtcCodes('vag').find((c) => c.startsWith('B1'))!;

const vinReply = (vin: string): Buffer => Buffer.concat([Buffer.from([0x49, 0x02, 0x01]), Buffer.from(vin, 'latin1')]);

/** Answers mode 03 with `code` and mode 09 02 with `vin`; everything else is NO DATA. */
function requester(code: string, vin: string | null): ObdRequester & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    async sendAll(request: Buffer) {
      const hex = request.toString('hex');
      sent.push(hex);
      if (hex === '03') return [Buffer.from([0x43, 0x01, ...encodeDtc(code)])];
      if (hex === '0902' && vin) return [vinReply(vin)];
      throw new Error('NO DATA');
    }
  };
}

describe('brand-specific codes (SPEC 0086 RF3)', () => {
  it('describes a Volkswagen code after reading a group VIN', async () => {
    const report = await readDtcReport(requester(VAG_P, 'VSSZZZ6FZJR000001'));
    expect(report.vag).toBe(true);
    expect(report.dtcs[0].known).toBe(true);
  });

  it.each([['VF1XXXXXXXX000001'], [null]])('keeps the fallback for VIN %s', async (vin) => {
    const report = await readDtcReport(requester(VAG_P, vin));
    expect(report.vag).toBe(false);
    expect(report.dtcs[0].known).toBe(false);
  });

  it('does not ask for the VIN when no code needs it', async () => {
    const fake = requester('P0301', 'VSSZZZ6FZJR000001');
    const report = await readDtcReport(fake);
    expect(fake.sent).not.toContain('0902');
    expect(report).not.toHaveProperty('vag');
  });

  it('describes a unit B code only for the group, else sends to a workshop', () => {
    const empty: DtcReport = { dtcs: [], freezeFrame: null, errors: [] };
    const units = [
      {
        ecu: '714',
        unitName: 'Cuadro de instrumentos',
        outcome: 'ok' as const,
        dtcs: [{ code: `${VAG_B}-11`, saeCode: decodeDtcBytes(...encodeDtc(VAG_B)).code, statusByte: 0x08 }]
      }
    ];
    expect(mergeUnitDtcs({ ...empty, vag: true }, units, null).dtcs[0]).toMatchObject({ known: true, udsCode: `${VAG_B}-11` });
    expect(mergeUnitDtcs(empty, units, null).dtcs[0]).toMatchObject({ known: false, description: ASK_A_WORKSHOP_TEXT });
  });
});
