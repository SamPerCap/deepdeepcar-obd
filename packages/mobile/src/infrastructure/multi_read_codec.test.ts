import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import {
  MAX_PIDS_PER_REQUEST,
  MAX_DIDS_PER_REQUEST,
  buildMultiDidRequest,
  buildMultiPidRequest,
  expectedFrames,
  multiPidReplyLength,
  multiDidReplyLength,
  parseMultiDidResponse,
  parseMultiPidResponse
} from './multi_read_codec';

/** Oracle (§14): the reply an ECU builds for these PIDs and payloads, computed from the inputs. */
function pidReply(parts: ReadonlyArray<readonly [number, number[]]>): Buffer {
  return Buffer.from([0x41, ...parts.flatMap(([pid, data]) => [pid, ...data])]);
}
function didReply(parts: ReadonlyArray<readonly [number, number[]]>): Buffer {
  return Buffer.from([0x62, ...parts.flatMap(([did, data]) => [did >> 8, did & 0xff, ...data])]);
}
const hex = (b: Buffer | undefined): string => (b ? b.toString('hex') : 'missing');

describe('multi-PID codec', () => {
  const lengths = new Map<number, number>([
    [0x0c, 2],
    [0x0d, 1],
    [0x05, 1],
    [0x11, 1],
    [0x0b, 1],
    [0x0e, 1],
    [0x01, 4]
  ]);
  const lengthOf = (pid: number): number | undefined => lengths.get(pid);

  it('builds one request of up to 6 PIDs (one CAN frame)', () => {
    expect(buildMultiPidRequest([0x0c, 0x0d]).toString('hex')).toBe('010c0d');
    expect(MAX_PIDS_PER_REQUEST).toBe(6);
    expect(() => buildMultiPidRequest([1, 2, 3, 4, 5, 6, 7])).toThrow(ProtocolError);
    expect(() => buildMultiPidRequest([])).toThrow(ProtocolError);
  });

  it('splits a single-frame and a multi-frame reply by each PID length', () => {
    const small: Array<[number, number[]]> = [
      [0x0c, [0x1a, 0xf8]],
      [0x0d, [0x32]]
    ];
    const got = parseMultiPidResponse(pidReply(small), [0x0c, 0x0d], lengthOf);
    for (const [pid, data] of small) expect(hex(got.get(pid))).toBe(Buffer.from(data).toString('hex'));

    const big: Array<[number, number[]]> = [
      [0x0c, [0x0f, 0xa0]],
      [0x0d, [0x50]],
      [0x05, [0x7b]],
      [0x11, [0x40]],
      [0x0b, [0x64]],
      [0x0e, [0x8c]]
    ];
    const reply = pidReply(big);
    expect(reply.length).toBeGreaterThan(7); // ISO-TP multi-frame on the wire
    const all = parseMultiPidResponse(reply, big.map(([p]) => p), lengthOf);
    expect(all.size).toBe(6);
    for (const [pid, data] of big) expect(hex(all.get(pid))).toBe(Buffer.from(data).toString('hex'));
  });

  it('accepts replies in another order and omitted PIDs (unsupported ones are left out)', () => {
    const got = parseMultiPidResponse(pidReply([[0x0d, [0x32]], [0x0c, [0x1a, 0xf8]]]), [0x0c, 0x0d, 0x05], lengthOf);
    expect([...got.keys()].sort()).toEqual([0x0c, 0x0d]);
    expect(got.has(0x05)).toBe(false);
  });

  it.each([0x00, 0x55, 0xaa, 0xcc])('SPEC 0084: a tail of filler 0x%x is ignored, after at least one code', (pad) => {
    const len = (pid: number): number | undefined => ({ 0x0c: 2, 0x0d: 1 })[pid];
    const reply = [0x41, 0x0c, 0x1a, 0xf8, 0x0d, 0x32];
    expect(parseMultiPidResponse([...reply, pad, pad, pad], [0x0c, 0x0d], len).size).toBe(2);
    expect(() => parseMultiPidResponse([0x41, pad, pad, pad], [0x0c, 0x0d], len)).toThrow();
    expect(() => parseMultiPidResponse([...reply, pad, 0x01], [0x0c, 0x0d], len)).toThrow(); // mixed tail
    expect(() => parseMultiPidResponse([...reply, ...Array(8).fill(pad)], [0x0c, 0x0d], len)).toThrow(); // longer than a frame
  });

  it('SPEC 0084: a filler byte that is a code still expected is read as that code', () => {
    const len = (pid: number): number | undefined => ({ 0x0d: 1, 0x55: 1 })[pid];
    const parts = parseMultiPidResponse([0x41, 0x0d, 0x32, 0x55, 0x55], [0x0d, 0x55], len);
    expect(Array.from(parts.get(0x55) as Buffer)).toEqual([0x55]);
  });

  it('rejects truncated, foreign and unknown-length replies', () => {
    const full = pidReply([[0x0c, [0x1a, 0xf8]], [0x0d, [0x32]]]);
    expect(() => parseMultiPidResponse(full.subarray(0, full.length - 1), [0x0c, 0x0d], lengthOf)).toThrow(ProtocolError);
    expect(() => parseMultiPidResponse(pidReply([[0x0f, [0x40]]]), [0x0c, 0x0d], lengthOf)).toThrow(ProtocolError);
    expect(() => parseMultiPidResponse(pidReply([[0x10, [1, 2]]]), [0x10], lengthOf)).toThrow(ProtocolError);
    expect(() => parseMultiPidResponse(Buffer.from([0x7f, 0x01, 0x12]), [0x0c], lengthOf)).toThrow(ProtocolError);
    expect(() => parseMultiPidResponse(Buffer.from([0x41]), [0x0c], lengthOf)).toThrow(ProtocolError);
    // the same PID twice is malformed too
    expect(() => parseMultiPidResponse(pidReply([[0x0d, [1]], [0x0d, [2]]]), [0x0d], lengthOf)).toThrow(ProtocolError);
  });

  it('computes the reply length the request should produce', () => {
    expect(multiPidReplyLength([0x0c, 0x0d], lengthOf)).toBe(1 + 3 + 2);
    expect(multiPidReplyLength([0x0c, 0x99], lengthOf)).toBeNull();
  });
});

describe('multi-DID codec', () => {
  const lengths = new Map<number, number>([
    [0x11bd, 2],
    [0x24fc, 2],
    [0x14cb, 1]
  ]);
  const lengthOf = (did: number): number | undefined => lengths.get(did);

  it('builds one request of up to 3 DIDs (one CAN frame)', () => {
    expect(buildMultiDidRequest([0x11bd, 0x24fc]).toString('hex')).toBe('2211bd24fc');
    expect(MAX_DIDS_PER_REQUEST).toBe(3);
    expect(() => buildMultiDidRequest([1, 2, 3, 4])).toThrow(ProtocolError);
  });

  it('splits the reply by DID, and reports a negative response as an NRC', () => {
    const parts: Array<[number, number[]]> = [
      [0x11bd, [0x0e, 0x00]],
      [0x24fc, [0x01, 0x90]],
      [0x14cb, [0x03]]
    ];
    const got = parseMultiDidResponse(didReply(parts), parts.map(([d]) => d), lengthOf);
    for (const [did, data] of parts) expect(hex(got.get(did))).toBe(Buffer.from(data).toString('hex'));
    expect(() => parseMultiDidResponse(Buffer.from([0x7f, 0x22, 0x13]), [0x11bd, 0x24fc], lengthOf)).toThrow(UDSNegativeResponseError);
    const truncated = didReply(parts);
    expect(() => parseMultiDidResponse(truncated.subarray(0, truncated.length - 1), [0x11bd, 0x24fc, 0x14cb], lengthOf)).toThrow(ProtocolError);
    expect(multiDidReplyLength([0x11bd, 0x14cb], lengthOf)).toBe(1 + 4 + 3);
  });
});

describe('expectedFrames', () => {
  it('counts ISO-TP frames: single frame up to 7 bytes, then 6 + 7 per consecutive frame', () => {
    const oracle = (len: number): number => (len <= 7 ? 1 : 1 + Math.ceil((len - 6) / 7));
    for (const len of [1, 6, 7, 8, 13, 14, 20, 27, 40]) expect(expectedFrames(len)).toBe(oracle(len));
    expect(expectedFrames(7)).toBe(1);
    expect(expectedFrames(8)).toBe(2);
    expect(expectedFrames(13)).toBe(2);
    expect(expectedFrames(14)).toBe(3);
  });
});
