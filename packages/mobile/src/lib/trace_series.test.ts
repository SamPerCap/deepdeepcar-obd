import { analyzeTrace, valueAt, pointsUntil, nextReplayPosition, REPLAY_PIDS } from './trace_series';
import type { SessionTrace, TraceFrame } from '@/core/value_objects/session_trace';

const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex');
let seq = 0;
const tx = (tMs: number, cmd: string): TraceFrame => ({ seq: seq++, tMs, dir: 'tx', hex: hex(`${cmd}\r`) });
const rx = (tMs: number, text: string): TraceFrame => ({ seq: seq++, tMs, dir: 'rx', hex: hex(text) });
const trace = (frames: TraceFrame[]): SessionTrace => ({
  header: { format: 'ddc-trace', version: 1, startedAt: null, appVersion: 't', adapter: {}, note: '' },
  frames
});

describe('analyzeTrace', () => {
  it('decodifica rpm y velocidad (ATH0/ATS0), reensamblando rx troceado hasta el prompt', () => {
    const rpmBytes = [0x1a, 0xf8];
    const t = trace([
      tx(0, '010C'),
      rx(10, '410C1A'),
      rx(12, 'F8\r\r>'),
      tx(100, '010D'),
      rx(110, '410D32\r\r>'),
      tx(200, '0100'),
      rx(210, '4100BE3FA813\r\r>'),
      tx(300, '010F'),
      rx(310, '410F45\r\r>')
    ]);
    const a = analyzeTrace(t);
    const rpm = a.series.find((s) => s.pid === 0x0c)!;
    expect(rpm.points).toEqual([{ tMs: 10, value: REPLAY_PIDS[0x0c].decode(Buffer.from(rpmBytes)) }]);
    expect(rpm.points[0].value).toBe((0x1a * 256 + 0xf8) / 4);
    expect(a.series.find((s) => s.pid === 0x0d)!.points).toEqual([{ tMs: 110, value: 0x32 }]);
    // 0C, 0D y 0F (sin gráfica) cuentan; el mapa 00 no.
    expect(a.parameterCount).toBe(3);
  });

  it('con cabeceras (ATH1) y respuestas NO DATA', () => {
    const t = trace([tx(0, '0105'), rx(5, '7E803410550\r\r>'), tx(10, '0142'), rx(15, 'NO DATA\r\r>')]);
    const a = analyzeTrace(t);
    expect(a.series).toEqual([{ pid: 0x05, label: 'Refrigerante', unit: '°C', points: [{ tMs: 5, value: 0x50 - 40 }] }]);
  });

  it('traza vacía o sin modo 01: sin series', () => {
    expect(analyzeTrace(trace([]))).toEqual({ series: [], parameterCount: 0 });
  });
});

describe('reproductor', () => {
  const pts = [{ tMs: 0, value: 1 }, { tMs: 100, value: 2 }, { tMs: 200, value: 3 }];
  it('valueAt: último valor <= t', () => {
    expect(valueAt(pts, -1)).toBeNull();
    expect(valueAt(pts, 0)).toBe(1);
    expect(valueAt(pts, 150)).toBe(2);
    expect(valueAt(pts, 999)).toBe(3);
  });
  it('pointsUntil', () => {
    expect(pointsUntil(pts, 100)).toEqual([1, 2]);
  });
  it('nextReplayPosition para al final', () => {
    expect(nextReplayPosition(0, 1000, 250)).toEqual({ position: 250, ended: false });
    expect(nextReplayPosition(900, 1000, 250)).toEqual({ position: 1000, ended: true });
  });
});
