import { ecuLabel, type DtcReport, type ReportedDtc } from '@/application/services/dtc_service';
import { monitorName, type MonitorTest } from '@/core/value_objects/monitor_results';
import { sortDtcs } from '@/lib/dtc_advice';

/**
 * SPEC 0063 RF4 — fault list grouped by control unit for «Averías»: the engine first («Motor»,
 * its OBD codes and its own fault memory), then each unit in read order. A unit that answered
 * with an empty list shows «Sin averías»; one that did not offer / could not answer shows why.
 */
export const NO_FAULTS_TEXT = 'Sin averías';
const ENGINE_TITLE = 'Motor';
const ENGINE_RESPONSE_IDS = new Set(['7E8', '7E0']);

export interface UnitDtcGroup {
  readonly key: string;
  readonly title: string;
  readonly dtcs: readonly ReportedDtc[];
  /** «Sin averías» or the outcome text; absent when the group has DTCs. */
  readonly note?: string;
}

/** 7E8-7EF (OBD response ids) → 7E0-7E7 (request ids), so an ECU's OBD and UDS codes share one group. */
function requestId(ecu: string): string {
  const m = /^7E([89A-F])$/.exec(ecu);
  return m ? `7E${(parseInt(m[1], 16) - 8).toString(16).toUpperCase()}` : ecu;
}

function groupOf(d: ReportedDtc): { key: string; title: string } {
  if (d.source === 'uds') {
    const ecu = (d.ecu ?? '').toUpperCase();
    return ENGINE_RESPONSE_IDS.has(ecu) ? { key: 'engine', title: ENGINE_TITLE } : { key: ecu, title: d.unitName ?? ecuLabel(ecu) ?? ecu };
  }
  const ecu = d.ecu?.toUpperCase() ?? null;
  if (ecu === null || ENGINE_RESPONSE_IDS.has(ecu)) return { key: 'engine', title: ENGINE_TITLE };
  return { key: requestId(ecu), title: ecuLabel(ecu) ?? ecu };
}

/** Groups in display order; DTCs inside a group sorted like the flat list (sortDtcs). */
export function groupDtcsByUnit(report: DtcReport): UnitDtcGroup[] {
  const groups = new Map<string, { title: string; dtcs: ReportedDtc[]; note?: string }>();
  const ensure = (key: string, title: string) => {
    let g = groups.get(key);
    if (!g) {
      g = { title, dtcs: [] };
      groups.set(key, g);
    }
    return g;
  };
  ensure('engine', ENGINE_TITLE);
  for (const unit of report.units ?? []) {
    if (!ENGINE_RESPONSE_IDS.has(unit.ecu.toUpperCase())) ensure(unit.ecu.toUpperCase(), unit.unitName);
  }
  for (const d of report.dtcs) {
    const { key, title } = groupOf(d);
    ensure(key, title).dtcs.push(d);
  }
  for (const unit of report.units ?? []) {
    const key = ENGINE_RESPONSE_IDS.has(unit.ecu.toUpperCase()) ? 'engine' : unit.ecu.toUpperCase();
    const g = groups.get(key);
    if (g && unit.outcome !== 'ok' && unit.message) g.note = unit.message;
  }
  return [...groups.entries()].map(([key, g]) => ({
    key,
    title: g.title,
    dtcs: sortDtcs(g.dtcs),
    ...(g.dtcs.length > 0 ? {} : { note: g.note ?? NO_FAULTS_TEXT })
  }));
}

/** SPEC 0076 RF2 — groups split for the compact «Averías»: with faults, faultless, not read (order kept). */
export function splitDtcGroups(groups: readonly UnitDtcGroup[]): { withFaults: UnitDtcGroup[]; faultless: UnitDtcGroup[]; unread: UnitDtcGroup[] } {
  const withFaults = groups.filter((g) => g.dtcs.length > 0);
  const faultless = groups.filter((g) => g.dtcs.length === 0 && (g.note ?? NO_FAULTS_TEXT) === NO_FAULTS_TEXT);
  const unread = groups.filter((g) => g.dtcs.length === 0 && g.note !== undefined && g.note !== NO_FAULTS_TEXT);
  return { withFaults, faultless, unread };
}

/** «1 confirmada · 2 pendientes» for a group header. */
export function faultCountText(group: UnitDtcGroup): string {
  const stored = group.dtcs.filter((d) => d.status === 'stored').length;
  const pending = group.dtcs.length - stored;
  const parts: string[] = [];
  if (stored > 0) parts.push(`${stored} ${stored === 1 ? 'confirmada' : 'confirmadas'}`);
  if (pending > 0) parts.push(`${pending} ${pending === 1 ? 'pendiente' : 'pendientes'}`);
  return parts.join(' · ');
}

/** Row label of a DTC inside its unit group: the full UDS code when there is one. */
export function unitDtcLabel(d: ReportedDtc): string {
  const status = d.status === 'stored' ? 'confirmada' : 'pendiente';
  return `${d.udsCode ?? d.code} · ${status}${d.permanent ? ' · permanente' : ''}`;
}

export interface MonitorRow {
  readonly key: string;
  readonly label: string;
  readonly detail: string;
  readonly pass: boolean;
}

const num = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '')).replace('.', ',');

/** «Resultados de autodiagnóstico»: one row per test, failed ones first. */
export function monitorRows(tests: readonly MonitorTest[]): MonitorRow[] {
  return [...tests]
    .sort((a, b) => Number(a.pass) - Number(b.pass) || a.mid - b.mid || a.tid - b.tid)
    .map((t) => {
      const unit = t.unit ? ` ${t.unit}` : '';
      const raw = t.scaled ? '' : ' (sin escala)';
      return {
        key: `${t.mid}:${t.tid}`,
        label: `${monitorName(t.mid)} · prueba ${t.tid.toString(16).toUpperCase().padStart(2, '0')} · ${t.pass ? 'correcta' : 'fallida'}`,
        detail: `Valor ${num(t.value)}${unit}; límites ${num(t.min)} a ${num(t.max)}${unit}${raw}.`,
        pass: t.pass
      };
    });
}
