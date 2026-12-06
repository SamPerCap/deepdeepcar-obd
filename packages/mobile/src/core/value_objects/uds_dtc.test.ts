import { encodeDtc } from '@/core/value_objects/dtc';
import { decodeUdsDtcStatus, isActiveUdsDtc, parseUdsDtcList, udsDtcCode, UdsDtcParseError } from '@/core/value_objects/uds_dtc';

/** Record bytes built from the SAE code (encodeDtc) so the oracle is computed, not hand-typed (§14). */
const record = (code: string, ftb: number, status: number): number[] => [...encodeDtc(code), ftb, status];
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

describe('udsDtcCode', () => {
  it.each([
    ['P0301', 0x00],
    ['B1234', 0x1b],
    ['C0035', 0x29],
    ['U0155', 0x87],
    ['P2015', 0xff]
  ])('%s with failure type %i → «code-FT»', (code, ftb) => {
    const [a, b] = encodeDtc(code);
    expect(udsDtcCode([a, b, ftb])).toBe(`${code}-${hex2(ftb)}`);
  });
});

describe('decodeUdsDtcStatus', () => {
  const names = [
    'testFailed',
    'testFailedThisCycle',
    'pending',
    'confirmed',
    'testNotCompletedSinceClear',
    'testFailedSinceClear',
    'testNotCompletedThisCycle',
    'warningIndicatorRequested'
  ] as const;
  it.each(names.map((name, bit) => [name, bit] as const))('%s is bit %i alone', (name, bit) => {
    const status = decodeUdsDtcStatus(1 << bit);
    for (const other of names) expect(status[other]).toBe(other === name);
  });
  it('0xFF sets every flag, 0x00 none', () => {
    expect(Object.values(decodeUdsDtcStatus(0xff)).every(Boolean)).toBe(true);
    expect(Object.values(decodeUdsDtcStatus(0x00)).some(Boolean)).toBe(false);
  });
  it('active = any of bits 0-3 or 5; «not completed» bits alone are not', () => {
    for (let byte = 0; byte < 256; byte++) {
      expect(isActiveUdsDtc(decodeUdsDtcStatus(byte))).toBe((byte & 0b0010_1111) !== 0);
    }
  });
});

describe('parseUdsDtcList', () => {
  it('no DTC: only the availability mask', () => {
    expect(parseUdsDtcList([0x59, 0x02, 0x7f])).toEqual({ availabilityMask: 0x7f, dtcs: [] });
  });

  it('one DTC with status flags', () => {
    const list = parseUdsDtcList([0x59, 0x02, 0xff, ...record('B1234', 0x1b, 0x09)]);
    expect(list.dtcs).toHaveLength(1);
    const [dtc] = list.dtcs;
    expect(dtc.code).toBe('B1234-1B');
    expect(dtc.sae).toMatchObject({ code: 'B1234', system: 'B' });
    expect(dtc.bytes).toEqual([...encodeDtc('B1234'), 0x1b]);
    expect(dtc.status).toMatchObject({ testFailed: true, confirmed: true, pending: false });
  });

  it('N DTCs in order, also for 59 0A', () => {
    const input: Array<[string, number, number]> = [
      ['P0301', 0x00, 0x2f],
      ['U0155', 0x00, 0x24],
      ['C0035', 0x29, 0x08]
    ];
    for (const sub of [0x02, 0x0a]) {
      const list = parseUdsDtcList([0x59, sub, 0xff, ...input.flatMap(([c, f, s]) => record(c, f, s))]);
      expect(list.dtcs.map((d) => [d.code, d.statusByte])).toEqual(input.map(([c, f, s]) => [`${c}-${hex2(f)}`, s]));
    }
  });

  it.each([
    ['truncated record', [0x59, 0x02, 0xff, ...record('P0301', 0, 0x08).slice(0, 3)]],
    ['wrong service', [0x62, 0x02, 0xff]],
    ['negative response', [0x7f, 0x19, 0x11]],
    ['unsupported sub-function', [0x59, 0x06, 0xff, 0x00, 0x00, 0x00, 0x00]],
    ['too short', [0x59, 0x02]]
  ])('%s is rejected', (_, bytes) => {
    expect(() => parseUdsDtcList(bytes)).toThrow(UdsDtcParseError);
  });
});
