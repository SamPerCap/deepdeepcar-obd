import type { SessionTrace } from '@/core/value_objects/session_trace';
import { parseElm327Messages } from '@/infrastructure/ble/elm327_codec';

/**
 * Evolución de UI, paso 3 — series temporales para el replay del Historial, sacadas de una traza
 * `ddc-trace` v1: se reensambla cada respuesta rx hasta el prompt `>` y se decodifican las
 * respuestas de modo 01 (41 PID …) de los PIDs de la tabla. Pura: no toca transporte.
 */
export interface SeriesPoint { tMs: number; value: number }
export interface TraceSeries { pid: number; label: string; unit: string; points: SeriesPoint[] }

interface PidFormula { label: string; unit: string; bytes: number; decode: (d: Buffer) => number }

/** Fórmulas SAE J1979 de los PIDs que se grafican (el resto de PIDs cuenta como parámetro, sin gráfica). */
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
  /** PIDs de modo 01 distintos con respuesta (excluye los mapas de soporte 00/20/40…). */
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
      continue; // NO DATA, error del adaptador o trama rota: se ignora
    }
    for (const { data } of messages) {
      if (data.length < 2 || data[0] !== 0x41) continue;
      const pid = data[1];
      if (pid % 0x20 === 0) continue; // mapa de PIDs soportados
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

/** Último valor con tMs <= t (null si aún no hay ninguno). Búsqueda binaria: points va en orden. */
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

/** Puntos hasta t (la parte ya «reproducida» de la gráfica). */
export const pointsUntil = (points: readonly SeriesPoint[], t: number): number[] => points.filter((p) => p.tMs <= t).map((p) => p.value);

/** Paso del reproductor: avanza `stepMs` y para al final. */
export function nextReplayPosition(position: number, durationMs: number, stepMs: number): { position: number; ended: boolean } {
  const next = Math.min(durationMs, position + stepMs);
  return { position: next, ended: next >= durationMs };
}
