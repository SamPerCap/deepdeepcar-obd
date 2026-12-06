import { serializeTraceJsonl, type SessionTrace } from '@/core/value_objects/session_trace';
import { anonymizeTrace } from './trace_anonymizer';

const VIN = 'VSSZZZ6JZ9R123456';
const MAC = 'AA:BB:CC:11:22:33';
const DATE = '2026-11-28T10:00:00.000Z';
const hex = (s: string): string => Buffer.from(s, 'ascii').toString('hex');
const vinHex = Buffer.from(VIN, 'ascii').toString('hex').toUpperCase();

function traceWithPii(): SessionTrace {
  return {
    header: { format: 'ddc-trace', version: 1, startedAt: DATE, appVersion: '0.1.0', adapter: { name: 'IOS-Vlink', address: MAC }, note: `coche ${MAC}` },
    frames: [
      { seq: 0, tMs: 0, dir: 'open', hex: '' },
      { seq: 1, tMs: 10, dir: 'tx', hex: hex('0902\r') },
      { seq: 2, tMs: 60, dir: 'rx', hex: hex(`014\r0:490201${vinHex.slice(0, 6)}\r1:${vinHex.slice(6)}\r\r>`) },
      { seq: 3, tMs: 70, dir: 'tx', hex: hex('22F190\r') },
      { seq: 4, tMs: 120, dir: 'rx', hex: hex(`62F190${vinHex}\r\r>`) },
      { seq: 5, tMs: 130, dir: 'tx', hex: hex('010C\r') },
      { seq: 6, tMs: 160, dir: 'rx', hex: hex('410C1AF8\r\r>') }
    ]
  };
}

describe('anonymizeTrace (SPEC 0044 CA5)', () => {
  it('exported trace contains neither the VIN, the absolute date nor the MAC', () => {
    const exported = serializeTraceJsonl(anonymizeTrace(traceWithPii()));
    const decoded = exported + JSON.parse(`[${exported.trim().split('\n').join(',')}]`)
      .slice(1)
      .map((f: { hex: string }) => Buffer.from(f.hex, 'hex').toString('ascii'))
      .join('');
    expect(decoded).not.toContain(VIN);
    expect(decoded.toUpperCase()).not.toContain(vinHex);
    expect(decoded).not.toContain(vinHex.slice(6)); // nor the multi-frame chunk
    expect(decoded).not.toContain(DATE);
    expect(decoded).not.toContain('2026-11-28');
    expect(decoded).not.toContain(MAC);
    expect(decoded).not.toContain('IOS-Vlink');
  });

  it('keeps relative timing, order and non-VIN payloads intact, and does not mutate the input', () => {
    const input = traceWithPii();
    const out = anonymizeTrace(input);
    expect(out.frames.map((f) => [f.seq, f.tMs, f.dir])).toEqual(input.frames.map((f) => [f.seq, f.tMs, f.dir]));
    expect(out.frames[6].hex).toBe(input.frames[6].hex);
    expect(Buffer.from(out.frames[4].hex, 'hex').toString('ascii')).toMatch(/^62F190(58){17}\r\r>$/);
    expect(input.header.startedAt).toBe(DATE);
  });

  it('SPEC 0054 CA6: a negative VIN response stays negative and F18C is masked', () => {
    const serial = 'SN0123456789ABCD';
    const trace: SessionTrace = {
      header: traceWithPii().header,
      frames: [
        { seq: 0, tMs: 0, dir: 'tx', hex: hex('0902\r') },
        { seq: 1, tMs: 5, dir: 'rx', hex: hex('7F0912\r\r>') },
        { seq: 2, tMs: 9, dir: 'tx', hex: hex('22F18C\r') },
        { seq: 3, tMs: 12, dir: 'rx', hex: hex(`62F18C${Buffer.from(serial, 'ascii').toString('hex').toUpperCase()}\r\r>`) }
      ]
    };
    const out = anonymizeTrace(trace);
    expect(out.frames[1].hex).toBe(trace.frames[1].hex);
    const rx = Buffer.from(out.frames[3].hex, 'hex').toString('ascii');
    expect(rx.startsWith('62F18C')).toBe(true);
    expect(rx).not.toContain(Buffer.from(serial, 'ascii').toString('hex').toUpperCase());
  });

  it.each([
    ['0902', '490201'],
    ['22F190', '62F190'],
    ['22F18C', '62F18C'],
    ['22F17C', '62F17C']
  ])('SPEC 0061 AC6: the positive answer to %s is masked (identifying table)', (tx, prefix) => {
    const secret = Buffer.from('FAZITSECRET0123456789', 'ascii').toString('hex').toUpperCase();
    const trace: SessionTrace = {
      header: traceWithPii().header,
      frames: [
        { seq: 0, tMs: 0, dir: 'tx', hex: hex(`${tx}\r`) },
        // ATH1 multi-frame from a gateway unit: the identifying payload spans two lines.
        { seq: 1, tMs: 5, dir: 'rx', hex: hex(`77E1018${prefix}${secret.slice(0, 6)}\r77E21${secret.slice(6, 20)}\r\r>`) }
      ]
    };
    const rx = Buffer.from(anonymizeTrace(trace).frames[1].hex, 'hex').toString('ascii');
    expect(rx.startsWith(prefix)).toBe(true);
    expect(rx).not.toContain(secret.slice(6, 20));
  });
});
