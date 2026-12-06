jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { encodeDtc } from '@/core/value_objects/dtc';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ecuName } from '@/core/constants/ecu_names';
import {
  ERROR_TEXT,
  NO_ANSWER_TEXT,
  NOT_OFFERED_TEXT,
  readUnitDtcs,
  TOO_LONG_TEXT,
  UNREACHABLE_TEXT,
  type UnitDtcPorts
} from '@/application/services/unit_dtc_service';

type Answer = Buffer | Error;
function ports(answers: Record<string, Answer>): UnitDtcPorts & { sent: string[] } {
  const sent: string[] = [];
  return {
    sent,
    async request(ecu, data) {
      const key = `${ecu}:${data.toString('hex').toUpperCase()}`;
      sent.push(key);
      const a = answers[key];
      if (a === undefined) throw new Elm327Error('ELM327: NO DATA');
      if (a instanceof Error) throw a;
      return a;
    }
  };
}
const rec = (code: string, ftb: number, status: number): number[] => [...encodeDtc(code), ftb, status];
const hexOf = (bytes: number[]): string => Buffer.from(bytes).toString('hex').toUpperCase();

describe('readUnitDtcs', () => {
  it('lists DTCs per unit, asks 19 06 only for confirmed ones and keeps it as hex', async () => {
    const confirmed = rec('B1234', 0x1b, 0x09);
    const pending = rec('U0155', 0x00, 0x24);
    const ext = [0x59, 0x06, ...confirmed, 0x01, 0x02, 0x03];
    const p = ports({
      '714:1902FF': Buffer.from([0x59, 0x02, 0xff, ...confirmed, ...pending]),
      [`714:1906${hexOf(confirmed.slice(0, 3))}FF`]: Buffer.from(ext),
      '710:1902FF': Buffer.from([0x59, 0x02, 0xff])
    });
    const [cluster, gateway] = await readUnitDtcs(p, ['714', '710']);
    expect(cluster).toMatchObject({ ecu: '714', unitName: ecuName('714'), outcome: 'ok' });
    expect(cluster.dtcs).toEqual([
      { code: 'B1234-1B', saeCode: 'B1234', statusByte: 0x09, extendedHex: hexOf(ext) },
      { code: 'U0155-00', saeCode: 'U0155', statusByte: 0x24 }
    ]);
    expect(gateway).toMatchObject({ ecu: '710', outcome: 'ok', dtcs: [] });
    expect(p.sent.filter((s) => s.includes(':1906'))).toHaveLength(1);
  });

  it('the engine is labelled «Motor»', async () => {
    const [engine] = await readUnitDtcs(ports({ '7E0:1902FF': Buffer.from([0x59, 0x02, 0xff]) }), ['7E0']);
    expect(engine.unitName).toBe('Motor');
  });

  it('drops records with only «not completed» status bits', async () => {
    const [r] = await readUnitDtcs(ports({ '714:1902FF': Buffer.from([0x59, 0x02, 0xff, ...rec('B1234', 0, 0x50)]) }), ['714']);
    expect(r.dtcs).toEqual([]);
  });

  it.each([0x11, 0x12, 0x31])('NRC 0x%s → not offered (not an error)', async (nrc) => {
    const [r] = await readUnitDtcs(ports({ '746:1902FF': Buffer.from([0x7f, 0x19, nrc]) }), ['746']);
    expect(r).toMatchObject({ outcome: 'not_offered', message: NOT_OFFERED_TEXT, dtcs: [] });
  });

  it('other outcomes: too long, no answer, other NRC, unreadable list; one failure does not stop the rest', async () => {
    const p = ports({
      '714:1902FF': new AdapterUnsupportedError('ELM327: multi-frame answer from unit 714 needs flow control the adapter does not support.'),
      '746:1902FF': Buffer.from([0x7f, 0x19, 0x22]),
      '715:1902FF': Buffer.from([0x59, 0x02, 0xff, 0x01]),
      '713:1902FF': Buffer.from([0x59, 0x02, 0xff])
    });
    const results = await readUnitDtcs(p, ['714', '710', '746', '715', '713']);
    expect(results.map((r) => [r.ecu, r.outcome, r.message])).toEqual([
      ['714', 'too_long', TOO_LONG_TEXT],
      ['710', 'no_answer', NO_ANSWER_TEXT],
      ['746', 'error', ERROR_TEXT],
      ['715', 'error', ERROR_TEXT],
      ['713', 'ok', undefined]
    ]);
  });

  it('an adapter that cannot filter a unit → unreachable, not «demasiado larga»', async () => {
    const [r] = await readUnitDtcs(ports({ '714:1902FF': new AdapterUnsupportedError('ELM327: the adapter cannot filter responses from unit 714 (AT CRA rejected).') }), ['714']);
    expect(r).toMatchObject({ outcome: 'unreachable', message: UNREACHABLE_TEXT });
  });

  it('a link loss propagates', async () => {
    await expect(readUnitDtcs(ports({ '714:1902FF': new ConnectionError('lost') }), ['714'])).rejects.toBeInstanceOf(ConnectionError);
  });

  it('never sends anything but 19 02 / 19 06', async () => {
    const p = ports({ '714:1902FF': Buffer.from([0x59, 0x02, 0xff, ...rec('B1234', 0, 0x08)]) });
    await readUnitDtcs(p, ['714', '710']);
    expect(p.sent.every((s) => /:19(02|06)/.test(s))).toBe(true);
  });
});
