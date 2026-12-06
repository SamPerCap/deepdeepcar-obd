import { sensorKey, type SensorDefinition } from '@/core/value_objects/sensor_definition';
import { ecuName, ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { definitionForRef } from '@/lib/sensor_display_catalog';

/**
 * SPEC 0068 RF1: sensor search shared by «Sensores» (Explorer) and «En vivo». Pure.
 * A query matches when, without separators, it is part of a code («pid0c», «24FC»), or when
 * every one of its words appears in a code or in the texts (names, unit, control unit, category).
 */

export interface SensorSearchFields {
  /** Codes compared without separators: '0C', 'PID:0C', 'IDE00193'. */
  readonly codes: readonly string[];
  /** Free text: Spanish and English names, unit, control-unit name, category, description. */
  readonly texts: readonly string[];
}

/** Lowercase and without accents, so «Presión» and «presion» are the same word. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function compact(text: string): string {
  return normalizeSearch(text).replace(/[\s:_-]+/g, '');
}

/** Search fields of a catalog definition; the control unit comes from its `ecu` (engine when omitted). */
export function sensorSearchFields(def: SensorDefinition): SensorSearchFields {
  const codes = [def.code, sensorKey(def.kind, def.code), def.odxId ?? ''].filter((c) => c !== '');
  const texts = [def.name, def.nameEn, def.unit, ecuName(def.ecu ?? ENGINE_ECU_ADDRESS), def.category];
  return { codes, texts };
}

export function matchesSearch(fields: SensorSearchFields, query: string): boolean {
  const q = normalizeSearch(query.trim());
  if (q === '') return true;
  const codes = fields.codes.map(compact);
  const whole = compact(q);
  if (codes.some((c) => c.includes(whole))) return true;
  const text = normalizeSearch(fields.texts.join(' '));
  return q
    .split(/\s+/)
    .every((word) => text.includes(word) || codes.some((c) => c.includes(compact(word))));
}

/** Refs that match, order kept. A ref with no catalog entry only passes an empty query. */
export function searchSensorRefs(refs: readonly string[], query: string): string[] {
  if (query.trim() === '') return [...refs];
  return refs.filter((ref) => {
    const def = definitionForRef(ref);
    return def !== undefined && matchesSearch(sensorSearchFields(def), query);
  });
}

/** Empty-result text of a search (both screens). */
export const NO_SEARCH_MATCH = 'Ningún sensor coincide';
