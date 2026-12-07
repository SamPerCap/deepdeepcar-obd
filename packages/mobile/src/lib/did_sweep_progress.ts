import { didHex, orderSweepUnits, planSweep, plannedRequests, type SweepProgress } from '@/application/services/did_sweep_plan';
import { defaultRangesFor, DEFAULT_SWEEP_ORDER } from '@/config/did_sweep_ranges';
import { sweepUnitLabel } from '@/lib/did_sweep_format';

/**
 * SPEC 0071 RF6 — discovered vs pending per unit of the exploratory DID sweep (pure). The plan of a
 * unit is its default ranges (identifying DIDs excluded); custom ranges add work but not percentage.
 */
export type SweepUnitState = 'done' | 'running' | 'pending' | 'absent';

export const SWEEP_STATE_LABELS: Readonly<Record<SweepUnitState, string>> = {
  done: 'Completada',
  running: 'En curso',
  pending: 'Pendiente',
  absent: 'No presente'
};

/** Short Spanish names for the one-line summary («Cuadro 100 %»). */
const SHORT_NAMES: Readonly<Record<string, string>> = {
  '7E0': 'Motor',
  '7E1': 'Cambio',
  '714': 'Cuadro',
  '710': 'Pasarela',
  '746': 'Clima',
  '713': 'ABS',
  '715': 'Airbag',
  '712': 'Dirección',
  '70E': 'Electrónica',
  '70C': 'Columna',
  '70A': 'Aparcamiento',
  '773': 'Infotainment',
  '70B': 'Neumáticos'
};

export const shortUnitName = (ecu: string): string => SHORT_NAMES[ecu.toUpperCase()] ?? ecu.toUpperCase();

export interface UnitProgress {
  readonly planned: number;
  readonly done: number;
  /** floor(done / planned × 100); 100 only when nothing is pending. */
  readonly pct: number;
}

const defaultsOf = (ecu: string): Record<string, ReturnType<typeof defaultRangesFor>> => ({ [ecu]: defaultRangesFor(ecu) });

export function unitProgress(ecu: string, progress: readonly SweepProgress[]): UnitProgress {
  const key = ecu.toUpperCase();
  const planned = plannedRequests(planSweep([key], defaultsOf(key), []));
  const pending = plannedRequests(planSweep([key], defaultsOf(key), progress));
  const done = planned - pending;
  const pct = pending === 0 ? 100 : Math.min(99, Math.floor((done * 100) / planned));
  return { planned, done, pct };
}

export interface SweepUnitRow extends UnitProgress {
  readonly ecu: string;
  readonly name: string;
  readonly shortName: string;
  readonly hits: number;
  readonly state: SweepUnitState;
}

export interface SweepRowsInput {
  /** Units the latest discovery found (engine first, as `presentUnits`). */
  readonly present: readonly string[];
  readonly progress: readonly SweepProgress[];
  readonly hitCounts: Readonly<Record<string, number>>;
  readonly order?: readonly string[];
  /** Unit being swept right now. */
  readonly runningEcu?: string | null;
}

/** One row per present unit in sweep order, then units with stored progress that were not found («No presente»). */
export function sweepUnitRows(input: SweepRowsInput): SweepUnitRow[] {
  const present = [...new Set(input.present.map((u) => u.toUpperCase()))];
  const progressByUnit = new Map<string, UnitProgress>();
  const of = (ecu: string): UnitProgress => {
    let p = progressByUnit.get(ecu);
    if (!p) {
      p = unitProgress(ecu, input.progress);
      progressByUnit.set(ecu, p);
    }
    return p;
  };
  const remaining = Object.fromEntries(present.map((u) => [u, of(u).planned - of(u).done]));
  const ordered = orderSweepUnits(present, remaining, input.order ?? DEFAULT_SWEEP_ORDER);
  const absent = [...new Set(input.progress.map((p) => p.ecu.toUpperCase()))].filter((u) => !present.includes(u)).sort();
  const row = (ecu: string, isPresent: boolean): SweepUnitRow => {
    const p = of(ecu);
    const running = input.runningEcu?.toUpperCase() === ecu;
    const state: SweepUnitState = !isPresent ? 'absent' : p.pct === 100 ? 'done' : running || p.done > 0 ? 'running' : 'pending';
    return { ...p, ecu, name: sweepUnitLabel(ecu), shortName: shortUnitName(ecu), hits: input.hitCounts[ecu] ?? 0, state };
  };
  return [...ordered.map((u) => row(u, true)), ...absent.map((u) => row(u, false))];
}

/** Hits per unit (keys uppercase). */
export function hitCountsByUnit(hits: readonly { readonly ecu: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const h of hits) out[h.ecu.toUpperCase()] = (out[h.ecu.toUpperCase()] ?? 0) + 1;
  return out;
}

/** Units listed one by one in the summary line; more than this and the completed ones are counted. */
const SUMMARY_UNITS = 3;

/**
 * «Exploración: Cuadro 100 % · Motor 34 %» (Home). With many units: «Exploración: 4/9 completas ·
 * Clima 40 % · Motor 3 %». Null without present units.
 */
export function sweepSummaryLine(rows: readonly SweepUnitRow[]): string | null {
  const present = rows.filter((r) => r.state !== 'absent');
  if (present.length === 0) return null;
  const pct = (r: SweepUnitRow): string => `${r.shortName} ${r.pct} %`;
  if (present.length <= SUMMARY_UNITS) return `Exploración: ${present.map(pct).join(' · ')}`;
  const done = present.filter((r) => r.state === 'done').length;
  const open = present.filter((r) => r.state !== 'done');
  const shown = [...open.filter((r) => r.state === 'running'), ...open.filter((r) => r.state === 'pending')].slice(0, SUMMARY_UNITS - 1);
  return [`Exploración: ${done}/${present.length} completas`, ...shown.map(pct)].join(' · ');
}

/** Per-range detail lines shown when a unit row is expanded. */
export interface RangeSummary {
  readonly lines: string[];
  /** Ranges left out of `lines` beyond `max`. */
  readonly more: number;
  /** Complete ranges without any answer (not listed). */
  readonly quietComplete: number;
  /** Ranges of the plan never started. */
  readonly untouched: number;
}

/**
 * RF6: partly done ranges and ranges with hits, one line each («0x2200-0x22FF: 100 %, 1 respuesta»);
 * complete ranges without answers and untouched ranges are only counted.
 */
export function rangeSummary(ecu: string, progress: readonly SweepProgress[], hits: readonly { readonly ecu: string; readonly did: string }[], max = 8): RangeSummary {
  const key = ecu.toUpperCase();
  const rows = progress.filter((p) => p.ecu.toUpperCase() === key).sort((a, b) => a.start - b.start);
  const unitHits = hits.filter((h) => h.ecu.toUpperCase() === key).map((h) => parseInt(h.did, 16));
  const lines: string[] = [];
  let quietComplete = 0;
  for (const r of rows) {
    const size = r.end - r.start + 1;
    const done = Math.max(0, Math.min(r.doneUntil, r.end) - r.start + 1);
    const n = unitHits.filter((d) => d >= r.start && d <= r.end).length;
    if (done === size && n === 0) {
      quietComplete++;
      continue;
    }
    const pct = done === size ? 100 : Math.floor((done * 100) / size);
    lines.push(`0x${didHex(r.start)}-0x${didHex(r.end)}: ${pct} %${n > 0 ? `, ${n} ${n === 1 ? 'respuesta' : 'respuestas'}` : ''}`);
  }
  const started = new Set(rows.map((r) => r.start));
  const untouched = planSweep([key], defaultsOf(key), []).filter((c) => !started.has(c.start)).length;
  return { lines: lines.slice(0, max), more: Math.max(0, lines.length - max), quietComplete, untouched };
}
