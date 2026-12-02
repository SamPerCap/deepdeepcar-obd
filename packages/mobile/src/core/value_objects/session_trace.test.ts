import { normalizeTxHex, parseTraceJsonl, serializeTraceJsonl, type SessionTrace } from './session_trace';

const header = { format: 'ddc-trace', version: 1, startedAt: '2026-11-28T10:00:00.000Z', appVersion: '0.1.0', adapter: {}, note: '' };
const frame = { seq: 0, tMs: 0, dir: 'tx', hex: '303130430d' };
const jsonl = (...objs: unknown[]): string => objs.map((o) => JSON.stringify(o)).join('\n');

describe('SessionTrace schema (SPEC 0044 CA6)', () => {
  it('round-trips a valid JSONL trace', () => {
    const trace = parseTraceJsonl(jsonl(header, frame));
    expect(parseTraceJsonl(serializeTraceJsonl(trace))).toEqual(trace);
  });

  it.each<[string, string]>([
    ['empty text', ''],
    ['not JSON', 'hello'],
    ['unknown version', jsonl({ ...header, version: 2 }, frame)],
    ['wrong format tag', jsonl({ ...header, format: 'elm-emulator' }, frame)],
    ['missing header field', jsonl({ format: 'ddc-trace', version: 1 }, frame)],
    ['bad dir', jsonl(header, { ...frame, dir: 'up' })],
    ['non-hex payload', jsonl(header, { ...frame, hex: 'zz' })],
    ['odd-length hex', jsonl(header, { ...frame, hex: 'abc' })],
    ['negative seq', jsonl(header, { ...frame, seq: -1 })]
  ])('rejects %s', (_label, text) => {
    expect(() => parseTraceJsonl(text)).toThrow();
  });

  it('normalizeTxHex uppercases and strips spaces/CR', () => {
    expect(normalizeTxHex(Buffer.from('01 0c\r', 'ascii').toString('hex'))).toBe('010C');
  });

  it('serialized trace has the header on the first line', () => {
    const t: SessionTrace = parseTraceJsonl(jsonl(header, frame));
    expect(JSON.parse(serializeTraceJsonl(t).split('\n')[0]).format).toBe('ddc-trace');
  });
});
