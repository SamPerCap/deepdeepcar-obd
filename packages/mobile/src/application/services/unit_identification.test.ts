/** SPEC 0061 RF5 — identification card per unit (UDS F1xx DIDs, engine mode 09). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { identifyUnit, decodeIdentText, IDENTIFICATION_DIDS, type IdentificationPorts } from './unit_identification';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { logWarn } from '@/lib/logger';

const ascii = (s: string): number[] => [...Buffer.from(s, 'latin1')];
const positive = (did: number, payload: number[]): Buffer => Buffer.from([0x62, did >> 8, did & 0xff, ...payload]);

function ports(dids: Record<number, Buffer | Error>, mode09: Record<number, Buffer | Error> = {}): IdentificationPorts & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    readDid: async (ecu, did) => {
      reads.push(`${ecu}:${did.toString(16).toUpperCase()}`);
      const r = dids[did];
      if (r === undefined) return Buffer.from([0x7f, 0x22, 0x31]);
      if (r instanceof Error) throw r;
      return r;
    },
    readMode09: async (infoType) => {
      reads.push(`09${infoType.toString(16).padStart(2, '0').toUpperCase()}`);
      const r = mode09[infoType];
      if (r === undefined) throw new ProtocolError('ELM327: NO DATA');
      if (r instanceof Error) throw r;
      return r;
    }
  };
}

beforeEach(() => jest.clearAllMocks());

describe('decodeIdentText', () => {
  it('trims nulls, spaces and padding; empty → undefined', () => {
    expect(decodeIdentText(Buffer.from(ascii('5F0920730G \u0000\u0000')))).toBe('5F0920730G');
    expect(decodeIdentText(Buffer.from(ascii('ECM\u0000-EngineControl\u0000')))).toBe('ECM-EngineControl');
    expect(decodeIdentText(Buffer.from([0x00, 0x20, 0x00]))).toBeUndefined();
  });
});

describe('identifyUnit', () => {
  it('reads exactly F187/F189/F191/F197/F19E (never F18C or F17C) and decodes each', async () => {
    const p = ports({
      0xf187: positive(0xf187, ascii('ZZZ920SIM01 ')),
      0xf189: positive(0xf189, ascii('0412')),
      0xf197: positive(0xf197, ascii('KOMBI       '))
    });
    const card = await identifyUnit(p, '714', () => 42);
    expect(p.reads).toEqual(['714:F187', '714:F189', '714:F191', '714:F197', '714:F19E']);
    expect(Object.values(IDENTIFICATION_DIDS)).not.toContain(0xf18c);
    expect(Object.values(IDENTIFICATION_DIDS)).not.toContain(0xf17c);
    expect(card).toEqual({ ecuAddress: '714', readAt: 42, partNumber: 'ZZZ920SIM01', softwareVersion: '0412', systemName: 'KOMBI' });
  });

  it('NRC, timeout, adapter error or an echo of another DID = field absent; the error is logged', async () => {
    const p = ports({
      0xf187: new TimeoutError(3000, 'BLE'),
      0xf189: new ProtocolError('ELM327: incomplete multi-frame'),
      0xf191: positive(0xf190, ascii('WRONGDID')),
      0xf197: positive(0xf197, ascii('J533'))
    });
    const card = await identifyUnit(p, '710', () => 1);
    expect(card).toEqual({ ecuAddress: '710', readAt: 1, systemName: 'J533' });
    expect(logWarn).toHaveBeenCalledWith('unit_identification', expect.any(String), expect.objectContaining({ ecu: '710', did: 'F187' }));
  });

  it('a link loss propagates', async () => {
    const p = ports({ 0xf187: new ConnectionError('lost') });
    await expect(identifyUnit(p, '714')).rejects.toBeInstanceOf(ConnectionError);
  });

  it('engine adds CALID/CVN/ECU name when 09 00 advertises them', async () => {
    const calid = ascii('04C906016AB\u0000\u0000\u0000\u0000\u0000');
    const p = ports(
      { 0xf187: positive(0xf187, ascii('04C906016AB')) },
      {
        // 09 00 bitmap: info types 02, 04, 06 → byte 0 = 0x40|0x10|0x04; 0A → byte 1 = 0x40.
        0x00: Buffer.from([0x49, 0x00, 0x54, 0x40, 0x00, 0x00]),
        0x04: Buffer.from([0x49, 0x04, 0x01, ...calid]),
        0x06: Buffer.from([0x49, 0x06, 0x01, 0xa1, 0xb2, 0xc3, 0xd4]),
        0x0a: Buffer.from([0x49, 0x0a, 0x01, ...ascii('ECM\u0000-EngineControl\u0000\u0000\u0000')])
      }
    );
    const card = await identifyUnit(p, '7E0', () => 7);
    expect(card).toMatchObject({ partNumber: '04C906016AB', calibrationIds: ['04C906016AB'], cvns: ['A1B2C3D4'], ecuNameText: 'ECM-EngineControl' });
    expect(p.reads.filter((r) => r.startsWith('09'))).toEqual(['0900', '0904', '0906', '090A']);
  });

  it('engine: mode 09 types not advertised are not asked; non-engine units never ask mode 09', async () => {
    const p = ports({}, { 0x00: Buffer.from([0x49, 0x00, 0x40, 0x00, 0x00, 0x00]) }); // VIN only
    const card = await identifyUnit(p, '7E0', () => 1);
    expect(card).toEqual({ ecuAddress: '7E0', readAt: 1 });
    expect(p.reads.filter((r) => r.startsWith('09'))).toEqual(['0900']);
    const q = ports({});
    await identifyUnit(q, '714', () => 1);
    expect(q.reads.some((r) => r.startsWith('09'))).toBe(false);
  });

  it('several CALIDs and CVNs are split per item', async () => {
    const two = [...ascii('CAL1'.padEnd(16, '\u0000')), ...ascii('CAL2'.padEnd(16, '\u0000'))];
    const p = ports(
      {},
      {
        0x00: Buffer.from([0x49, 0x00, 0x14, 0x00, 0x00, 0x00]),
        0x04: Buffer.from([0x49, 0x04, 0x02, ...two]),
        0x06: Buffer.from([0x49, 0x06, 0x02, 0x00, 0x00, 0x00, 0x01, 0xff, 0xff, 0xff, 0xff])
      }
    );
    expect(await identifyUnit(p, '7E0', () => 1)).toMatchObject({ calibrationIds: ['CAL1', 'CAL2'], cvns: ['00000001', 'FFFFFFFF'] });
  });
});
