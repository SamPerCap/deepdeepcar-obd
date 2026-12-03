import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import type { VoltageProfile } from '@/core/constants/voltage_profiles';
import { currentVoltageProfile } from '@/store/vehicle_profile_store';
import { bandsFor, definitionForRef } from '@/lib/sensor_display_catalog';

/**
 * SPEC 0056 — plain-language meaning of a catalog sensor. The normal range is
 * generated from the same thresholds that colour the readings (bandsFor), so the
 * text can never disagree with the traffic light; `typical` is only a fallback.
 */

/** Spanish number: decimal comma, real minus sign, at most 2 decimals, no trailing zeros. */
export function formatNumberEs(x: number): string {
  const text = String(Number(x.toFixed(2))).replace('.', ',');
  return text.startsWith('-') ? `−${text.slice(1)}` : text;
}

function withUnit(x: number, unit: string): string {
  return `${formatNumberEs(x)} ${unit}`;
}

/** Clause for one severity: "Revisar desde 105 °C" / "con 12 % o menos" / "desde ±10 %". */
function clause(label: string, low: number | undefined, high: number | undefined, unit: string): string | null {
  if (low !== undefined && high !== undefined && low === -high) return `${label} desde ±${withUnit(high, unit)}`;
  const parts: string[] = [];
  if (low !== undefined) parts.push(`con ${withUnit(low, unit)} o menos`);
  if (high !== undefined) parts.push(`desde ${withUnit(high, unit)}`);
  return parts.length > 0 ? `${label} ${parts.join(' o ')}` : null;
}

/**
 * Plain-language normal range: from thresholds (PID 42 from the voltage profile), else the
 * hand-written `typical`, else undefined (the UI says nothing rather than invent a range).
 */
export function normalRangeText(def: SensorDefinition, profile: VoltageProfile = currentVoltageProfile()): string | undefined {
  const b = bandsFor(def, profile);
  if (!b) return def.typical;
  const u = def.unit;
  const low = b.warnLow ?? b.dangerLow;
  const high = b.warnHigh ?? b.dangerHigh;
  const normal =
    low !== undefined && high !== undefined
      ? `Entre ${withUnit(low, u)} y ${withUnit(high, u)}`
      : high !== undefined
        ? `Por debajo de ${withUnit(high, u)}`
        : `Por encima de ${withUnit(low as number, u)}`;
  const check = clause('Revisar', b.warnLow, b.warnHigh, u);
  const problem = clause(check ? 'problema' : 'Problema', b.dangerLow, b.dangerHigh, u);
  const alerts = [check, problem].filter((c): c is string => c !== null).join('; ');
  return `${normal}. ${alerts}.`;
}

/** Text the search matches: Spanish display name and SAE/English name. */
export function sensorSearchText(def: SensorDefinition): string {
  return `${def.name} ${def.nameEn}`;
}

export interface SensorMeaning {
  readonly summary: string;
  /** Undefined when neither thresholds nor `typical` say what is normal. */
  readonly normal?: string;
}

/** Meaning of a canonical ref ('PID:0C') or legacy odxId; undefined if not in the catalog. */
export function meaningForRef(ref: string, profile: VoltageProfile = currentVoltageProfile()): SensorMeaning | undefined {
  const def = definitionForRef(ref);
  return def ? { summary: def.summary, normal: normalRangeText(def, profile) } : undefined;
}
