import type { RecordingSummary } from '@/services/session_recording_repository';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import type { Traffic } from '@/core/value_objects/traffic';

/**
 * Evolución de UI, paso 3 — línea de tiempo de la pestaña Historial. Lógica pura:
 * une grabaciones (recording_sessions) y eventos (history_events), ordena y agrupa
 * por día local (Hoy, Ayer, fecha).
 */
export type HistoryEventKind = 'health_check' | 'dtc_read' | 'report';
export type HistoryKind = 'recording' | HistoryEventKind;

/** `unavailable` (UI paso 5b) falta en resúmenes guardados antes: se trata como desconocido. */
export interface HealthCheckSummary { verdict: Traffic; checks: number; observations: number; unavailable?: number }
export interface DtcReadSummary { stored: number; pending: number; freezeFrame: boolean; errors: number }
export interface ReportSummary { sections: string[] }

export type HistoryEventSummary =
  | { id: number; kind: 'health_check'; createdAt: number; summary: HealthCheckSummary }
  | { id: number; kind: 'dtc_read'; createdAt: number; summary: DtcReadSummary }
  | { id: number; kind: 'report'; createdAt: number; summary: ReportSummary };

export interface HistoryItem {
  key: string;
  kind: HistoryKind;
  id: number;
  at: number; // epoch ms
  durationMs: number | null;
  frameCount?: number;
  summary?: HealthCheckSummary | DtcReadSummary | ReportSummary;
}

export interface HistoryDay { key: string; label: string; items: HistoryItem[] }

export function buildTimeline(recordings: readonly RecordingSummary[], events: readonly HistoryEventSummary[]): HistoryItem[] {
  const items: HistoryItem[] = [
    ...recordings.map((r) => ({ key: `recording-${r.id}`, kind: 'recording' as const, id: r.id, at: r.startedAt, durationMs: r.durationMs, frameCount: r.frameCount })),
    ...events.map((e) => ({ key: `${e.kind}-${e.id}`, kind: e.kind, id: e.id, at: e.createdAt, durationMs: null, summary: e.summary }))
  ];
  return items.sort((a, b) => b.at - a.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

const dayKey = (d: Date): string => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «Hoy», «Ayer» o «lunes 24 nov» (con año si no es el de `now`). Días en hora local. */
export function dayLabel(t: number, now: number): string {
  const d = new Date(t);
  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (dayKey(d) === dayKey(today)) return 'Hoy';
  if (dayKey(d) === dayKey(yesterday)) return 'Ayer';
  const base = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === today.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** «Hoy, 08:05» / «lunes 24 nov, 08:05» (hora local, sin depender del locale del sistema). */
export function dateTimeLabel(t: number, now: number): string {
  const d = new Date(t);
  return `${dayLabel(t, now)}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Agrupa una lista ya ordenada (buildTimeline) por día local, conservando el orden. */
export function groupByDay(items: readonly HistoryItem[], now: number): HistoryDay[] {
  const groups: HistoryDay[] = [];
  for (const item of items) {
    const key = dayKey(new Date(item.at));
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, label: dayLabel(item.at, now), items: [item] });
  }
  return groups;
}

export function summarizeHealthCheck(r: HealthCheckResult): HealthCheckSummary {
  return {
    verdict: r.verdict,
    checks: r.checks.length,
    observations: r.checks.filter((c) => c.traffic === 'amber' || c.traffic === 'red').length,
    unavailable: r.checks.filter((c) => c.traffic === 'grey').length
  };
}

export function summarizeDtcRead(r: DtcReport): DtcReadSummary {
  return {
    stored: r.dtcs.filter((d) => d.status === 'stored').length,
    pending: r.dtcs.filter((d) => d.status === 'pending').length,
    freezeFrame: r.freezeFrame !== null && r.freezeFrame.values.length > 0,
    errors: r.errors.length
  };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m} min ${s % 60} s` : `${s} s`;
}

export const REPORT_SECTION_LABELS: Record<string, string> = {
  dtc: 'averías',
  preItv: 'pre-ITV',
  usedCar: 'segunda mano',
  health: 'chequeo',
  drift: 'deriva'
};

export const HISTORY_KIND_TITLES: Record<HistoryKind, string> = {
  recording: 'Grabación de sesión',
  health_check: 'Chequeo de salud',
  dtc_read: 'Lectura de averías',
  report: 'Informe PDF'
};

export function historyItemText(item: HistoryItem): { title: string; detail: string } {
  const title = HISTORY_KIND_TITLES[item.kind];
  if (item.kind === 'recording') {
    return { title, detail: `${formatDuration(item.durationMs ?? 0)} · ${plural(item.frameCount ?? 0, 'trama', 'tramas')}` };
  }
  if (item.kind === 'dtc_read') {
    const s = item.summary as DtcReadSummary;
    const total = s.stored + s.pending;
    const parts = [
      total === 0 ? 'Sin códigos' : `${plural(total, 'código', 'códigos')} (${plural(s.stored, 'confirmado', 'confirmados')}, ${plural(s.pending, 'pendiente', 'pendientes')})`
    ];
    if (s.freezeFrame) parts.push('freeze frame');
    if (s.errors > 0) parts.push(`${plural(s.errors, 'modo', 'modos')} sin respuesta`);
    return { title, detail: parts.join(' · ') };
  }
  if (item.kind === 'health_check') {
    const s = item.summary as HealthCheckSummary;
    const obs = s.observations === 0 ? 'sin observaciones' : plural(s.observations, 'observación', 'observaciones');
    const missing = s.unavailable ? ` · ${s.unavailable} sin datos` : '';
    return { title, detail: `${plural(s.checks, 'comprobación', 'comprobaciones')} · ${obs}${missing}` };
  }
  const s = item.summary as ReportSummary;
  return { title, detail: `${plural(s.sections.length, 'sección', 'secciones')}: ${s.sections.map((k) => REPORT_SECTION_LABELS[k] ?? k).join(', ')}` };
}

/**
 * UI paso 5b: estado de la fila (Correcto / Revisar / Problema / No disponible). Una lectura sin
 * códigos pero con modos sin respuesta, o un chequeo verde con comprobaciones sin datos, no es
 * Correcto. Grabaciones e informes no tienen estado (null).
 */
export function historyItemStatus(item: HistoryItem): Traffic | null {
  if (item.kind === 'dtc_read') {
    const s = item.summary as DtcReadSummary;
    return s.stored > 0 ? 'red' : s.pending > 0 ? 'amber' : s.errors > 0 ? 'grey' : 'green';
  }
  if (item.kind === 'health_check') {
    const s = item.summary as HealthCheckSummary;
    return s.verdict === 'green' && (s.unavailable ?? 0) > 0 ? 'grey' : s.verdict;
  }
  return null;
}

/** JSON del informe de averías: los Buffer del freeze frame van en hex. */
export interface StoredDtcReport {
  dtcs: DtcReport['dtcs'];
  freezeFrame: { dtc: NonNullable<DtcReport['freezeFrame']>['dtc']; values: { pid: number; hex: string }[] } | null;
  errors: DtcReport['errors'];
}

export function serializeDtcReport(r: DtcReport): StoredDtcReport {
  return {
    dtcs: r.dtcs,
    freezeFrame: r.freezeFrame ? { dtc: r.freezeFrame.dtc, values: r.freezeFrame.values.map((v) => ({ pid: v.pid, hex: Buffer.from(v.data).toString('hex') })) } : null,
    errors: r.errors
  };
}

export function deserializeDtcReport(s: StoredDtcReport): DtcReport {
  return {
    dtcs: s.dtcs,
    freezeFrame: s.freezeFrame ? { dtc: s.freezeFrame.dtc, values: s.freezeFrame.values.map((v) => ({ pid: v.pid, data: Buffer.from(v.hex, 'hex') })) } : null,
    errors: s.errors
  };
}
