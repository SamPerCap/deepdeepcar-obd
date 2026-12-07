import type { DtcReport } from '@/application/services/dtc_service';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { groupDtcsByUnit, NO_FAULTS_TEXT, type UnitDtcGroup } from '@/lib/unit_dtc_view';

/**
 * SPEC 0075 — per-unit view of Coche → Centralitas and the unit detail (pure): the unit's group
 * in the last fault read and how many sensors discovery found on it.
 */
export type UnitFaultState = 'unread' | 'ok' | 'faults' | 'note';

export interface UnitFaultView {
  readonly state: UnitFaultState;
  /** Short word for the row: «2 averías», «sin averías», «sin leer» or the outcome note. */
  readonly word: string;
  readonly group: UnitDtcGroup | null;
}

/** Group key of `groupDtcsByUnit` for a unit address (the engine's is 'engine'). */
export function unitGroupKey(address: string): string {
  const a = address.toUpperCase();
  return a === ENGINE_ECU_ADDRESS ? 'engine' : a;
}

export function unitFaults(address: string, report: DtcReport | null): UnitFaultView {
  // A unit has a group only when it was read (report.units) or reported codes; else it is unread.
  const group = report ? groupDtcsByUnit(report).find((g) => g.key === unitGroupKey(address)) ?? null : null;
  if (!group) return { state: 'unread', word: 'sin leer', group: null };
  const n = group.dtcs.length;
  if (n > 0) return { state: 'faults', word: n === 1 ? '1 avería' : `${n} averías`, group };
  if (group.note && group.note !== NO_FAULTS_TEXT) return { state: 'note', word: group.note, group };
  return { state: 'ok', word: 'sin averías', group };
}

/** Supported codes discovery found on that unit (0 when it has no report). */
export function unitSensorCount(address: string, reports: readonly DiscoveryReport[]): number {
  const r = reports.find((x) => x.ecuAddress.toUpperCase() === address.toUpperCase());
  return r ? r.codes.filter((c) => c.status === 'SUPPORTED').length : 0;
}
