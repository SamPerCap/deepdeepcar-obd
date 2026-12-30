import { guestReason } from '@/services/car_data_guard';
import { execAsync, initConnectionTables } from '@/db/database';
import { UNIT_IDENTIFICATIONS_TABLE } from '@/db/schema';
import type { UnitIdentification } from '@/application/services/unit_identification';

const TEXT_FIELDS = ['partNumber', 'softwareVersion', 'hardwareNumber', 'systemName', 'odxFile', 'ecuNameText'] as const;
const LIST_FIELDS = ['calibrationIds', 'cvns'] as const;

interface UnitIdentificationRow {
  ecu_address: string;
  read_at: number;
  fields_json: string;
}

type Fields = Omit<UnitIdentification, 'ecuAddress' | 'readAt'>;

/** Only the known fields with the right type survive a round trip (a corrupt row loses fields, not the unit). */
function sanitize(raw: unknown): Fields {
  const out: Record<string, unknown> = {};
  if (raw === null || typeof raw !== 'object') return out;
  const obj = raw as Record<string, unknown>;
  for (const key of TEXT_FIELDS) if (typeof obj[key] === 'string') out[key] = obj[key];
  for (const key of LIST_FIELDS) {
    const v = obj[key];
    if (Array.isArray(v) && v.every((x) => typeof x === 'string')) out[key] = v;
  }
  return out as Fields;
}

function parseFields(json: string): Fields {
  try {
    return sanitize(JSON.parse(json));
  } catch {
    return {};
  }
}

/** SPEC 0061 RF5: replaces the card of (vehicleId, unit). Throws on SQL failure (the caller logs). */
export async function saveUnitIdentification(vehicleId: string, card: UnitIdentification): Promise<void> {
  if (guestReason() !== null) return;
  await initConnectionTables();
  const { ecuAddress, readAt, ...fields } = card;
  await execAsync(
    `INSERT OR REPLACE INTO ${UNIT_IDENTIFICATIONS_TABLE} (vehicle_id, ecu_address, read_at, fields_json) VALUES (?, ?, ?, ?)`,
    [vehicleId, ecuAddress, readAt, JSON.stringify(sanitize(fields))]
  );
}

/**
 * SPEC 0061: drops the cards of units not found by the latest discovery (gone, skipped because the
 * adapter cannot address them, or left over from a simulator session under the same vehicle id).
 */
export async function pruneUnitIdentifications(vehicleId: string, keep: readonly string[]): Promise<void> {
  if (guestReason() !== null) return;
  await initConnectionTables();
  const placeholders = keep.map(() => '?').join(', ');
  const notIn = keep.length > 0 ? ` AND ecu_address NOT IN (${placeholders})` : '';
  await execAsync(`DELETE FROM ${UNIT_IDENTIFICATIONS_TABLE} WHERE vehicle_id = ?${notIn}`, [vehicleId, ...keep]);
}

/** Every unit card of the vehicle, in storage order; [] if there is nothing or on SQL error (resilient read path). */
export async function loadUnitIdentifications(vehicleId: string): Promise<UnitIdentification[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(`SELECT ecu_address, read_at, fields_json FROM ${UNIT_IDENTIFICATIONS_TABLE} WHERE vehicle_id = ?`, [vehicleId]);
    return (result.rows._array as UnitIdentificationRow[]).map((row) => ({
      ecuAddress: row.ecu_address,
      readAt: row.read_at,
      ...parseFields(row.fields_json)
    }));
  } catch {
    return [];
  }
}
