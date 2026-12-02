import type { SessionTrace } from '@/core/value_objects/session_trace';
import { parseElm327Messages } from '@/infrastructure/ble/elm327_codec';

/**
 * UI evolution, step 3 — time series for the History replay, taken from a `ddc-trace` v1
 * trace: each rx response is reassembled up to the `>` prompt and the mode 01 responses
 * (41 PID …) of the table PIDs are decoded. Pure: does not touch transport.
 */
export interface SeriesPoint { tMs: number; value: number }
export interface TraceSeries { pid: number; label: string; unit: string; points: SeriesPoint[] }

interface PidFormula { label: string; unit: string; bytes: number; decode: (d: Buffer) => number }

/** SAE J1979 formulas of the PIDs that are charted (the other PIDs count as a parameter, without a chart). */
export const REPLAY_PIDS: Readonly<Record<number, PidFormula>> = {
  0x0c: { label: 'Régimen', unit: 'rpm', bytes: 2, decode: (d) => (d[0] * 256 + d[1]) / 4 },
  0x0d: { label: 'Velocidad', unit: 'km/h', bytes: 1, decode: (d) => d[0] },
  0x05: { label: 'Refrigerante', unit: '°C', bytes: 1, decode: (d) => d[0] - 40 },
  0x42: { label: 'Tensión módulo', unit: 'V', bytes: 2, decode: (d) => (d[0] * 256 + d[1]) / 1000 },
  0x11: { label: 'Acelerador', unit: '%', bytes: 1, decode: (d) => Math.round((d[0] * 100) / 255) },
  0x04: { label: 'Carga motor', unit: '%', bytes: 1, decode: (d) => Math.round((d[0] * 100) / 255) }
};

export interface TraceAnalysis {
  series: TraceSeries[];
  /** Distinct mode 01 PIDs with a response (excludes the support maps 00/20/40…). */
  parameterCount: number;
}

export function analyzeTrace(trace: SessionTrace): TraceAnalysis {
  const byPid = new Map<number, SeriesPoint[]>();
  const seen = new Set<number>();
  let rx = '';
  let rxStart = 0;
  for (const f of trace.frames) {
    if (f.dir !== 'rx') {
      if (f.dir === 'tx') rx = '';
      continue;
    }
    if (rx === '') rxStart = f.tMs;
    rx += Buffer.from(f.hex, 'hex').toString('latin1');
    if (!rx.includes('>')) continue;
    const text = rx;
    rx = '';
    let messages;
    try {
      messages = parseElm327Messages(text);
    } catch {
      continue; // NO DATA, adapter error or broken frame: ignored
    }
    for (const { data } of messages) {
      if (data.length < 2 || data[0] !== 0x41) continue;
      const pid = data[1];
      if (pid % 0x20 === 0) continue; // supported PIDs map
      seen.add(pid);
      const formula = REPLAY_PIDS[pid];
      if (!formula || data.length < 2 + formula.bytes) continue;
      const value = formula.decode(data.slice(2, 2 + formula.bytes));
      const list = byPid.get(pid) ?? [];
      list.push({ tMs: rxStart, value });
      byPid.set(pid, list);
    }
  }
  const series = Object.keys(REPLAY_PIDS)
    .map(Number)
    .filter((pid) => (byPid.get(pid)?.length ?? 0) > 0)
    .map((pid) => ({ pid, label: REPLAY_PIDS[pid].label, unit: REPLAY_PIDS[pid].unit, points: byPid.get(pid)! }));
  return { series, parameterCount: seen.size };
}

/** Last value with tMs <= t (null if there is none yet). Binary search: points are in order. */
export function valueAt(points: readonly SeriesPoint[], t: number): number | null {
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].tMs <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found < 0 ? null : points[found].value;
}

/** Points up to t (the already «played» part of the chart). */
export const pointsUntil = (points: readonly SeriesPoint[], t: number): number[] => points.filter((p) => p.tMs <= t).map((p) => p.value);

/** Player step: advances `stepMs` and stops at the end. */
export function nextReplayPosition(position: number, durationMs: number, stepMs: number): { position: number; ended: boolean } {
  const next = Math.min(durationMs, position + stepMs);
  return { position: next, ended: next >= durationMs };
}
