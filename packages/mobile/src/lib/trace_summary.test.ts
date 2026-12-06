import { summarizeTrace, MAX_SUMMARY_COMMANDS } from './trace_summary';
import type { SessionTrace, TraceFrame } from '@/core/value_objects/session_trace';

const hex = (s: string): string => Buffer.from(s, 'ascii').toString('hex');

function trace(steps: Array<[TraceFrame['dir'], string, number]>): SessionTrace {
  return {
    header: { format: 'ddc-trace', version: 1, startedAt: null, appVersion: '0.1.0', adapter: {}, note: '' },
    frames: steps.map(([dir, text, tMs], seq) => ({ seq, tMs, dir, hex: text ? hex(text) : '' }))
  };
}

describe('summarizeTrace (SPEC 0064 RF2)', () => {
  const t = trace([
    ['open', '', 0],
    ['tx', 'ATZ\r', 1],
    ['rx', '\r\rELM327 v1.5\r\r>', 801],
    ['tx', 'AT@1\r', 802],
    ['rx', 'OBDII to RS232 Interpreter\r\r>', 812],
    ['tx', 'ATDPN\r', 813],
    ['rx', 'A6\r\r>', 823],
    ['tx', '010C\r', 900],
    ['rx', '7E8 04 41 0C 0B B8\r\r>', 940],
    ['tx', '010C\r', 1000],
    ['rx', '7E8 04 41 0C 0B B8\r\r>', 1100],
    ['tx', '010C\r', 1200],
    ['rx', 'NO DATA\r\r>', 1260],
    ['tx', '22 F1 90\r', 1300],
    ['rx', '7E8 03 7F 22 31\r\r>', 1320],
    ['tx', '0105\r', 1400], // no response: timeout
    ['tx', '0105\r', 2000],
    ['rx', 'CAN ERROR\r\r>', 2010],
    ['drain', '', 2020],
    ['close', '', 2500]
  ]);
  const s = summarizeTrace(t);

  it('counts frames, link events and duration', () => {
    expect(s).toMatchObject({ durationMs: 2500, frames: t.frames.length, requests: t.frames.filter((f) => f.dir === 'tx').length, opens: 1, closes: 1, drains: 1 });
  });

  it('classifies OK, NO DATA, NRC with headers, timeout and ELM errors per command', () => {
    expect(s.commands['010C']).toMatchObject({ n: 3, ok: 2, noData: 1, timeout: 0 });
    expect(s.commands['22F190']).toMatchObject({ n: 1, ok: 0, nrc: { '31': 1 } });
    expect(s.commands['0105']).toMatchObject({ n: 2, timeout: 1, error: { 'CAN ERROR': 1 } });
    expect(s.commands.ATZ).toMatchObject({ n: 1, ok: 1 });
  });

  it('computes latency p50/max from tx→rx', () => {
    const lat = [40, 100, 60].sort((a, b) => a - b);
    expect(s.commands['010C'].latMsP50).toBe(lat[Math.floor((lat.length - 1) / 2)]);
    expect(s.commands['010C'].latMsMax).toBe(Math.max(...lat));
  });

  it('extracts the adapter banner, description and protocol', () => {
    expect(s.adapter).toEqual({ banner: 'ELM327 v1.5', description: 'OBDII to RS232 Interpreter', protocol: 'A6' });
  });

  it('empty trace → zeros and no adapter', () => {
    expect(summarizeTrace(trace([]))).toMatchObject({ durationMs: 0, frames: 0, requests: 0, commands: {}, adapter: {} });
  });

  it('caps distinct commands and counts the overflow', () => {
    const steps: Array<[TraceFrame['dir'], string, number]> = [];
    for (let i = 0; i < MAX_SUMMARY_COMMANDS + 5; i++) {
      steps.push(['tx', `22${i.toString(16).padStart(4, '0').toUpperCase()}\r`, i * 2]);
      steps.push(['rx', 'NO DATA\r\r>', i * 2 + 1]);
    }
    const r = summarizeTrace(trace(steps));
    expect(Object.keys(r.commands)).toHaveLength(MAX_SUMMARY_COMMANDS);
    expect(r.droppedCommands).toBe(5);
  });
});
