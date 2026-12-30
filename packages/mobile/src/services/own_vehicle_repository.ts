import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';

/** Hash of the own car's VIN (key in app_meta; no migration). */
const OWN_VEHICLE_KEY = 'own_vehicle_vin_hash';

export async function loadOwnVehicleHash(): Promise<string | null> {
  await initConnectionTables();
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [OWN_VEHICLE_KEY]);
  return (result.rows._array[0] as { value: string } | undefined)?.value ?? null;
}

export async function saveOwnVehicleHash(hash: string): Promise<void> {
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [OWN_VEHICLE_KEY, hash]);
}
