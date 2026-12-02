import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { isVoltageProfileId, type VoltageProfileId } from '@/core/constants/voltage_profiles';

/** Audit P1-5 — chosen voltage profile (key in app_meta; no new migration). */
const VOLTAGE_PROFILE_KEY = 'voltage_profile';

/** null if never chosen or the stored value is not valid (the default is used). */
export async function getStoredVoltageProfileId(): Promise<VoltageProfileId | null> {
  await initConnectionTables();
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [VOLTAGE_PROFILE_KEY]);
  const value = (result.rows._array[0] as { value: string } | undefined)?.value;
  return isVoltageProfileId(value) ? value : null;
}

export async function storeVoltageProfileId(id: VoltageProfileId): Promise<void> {
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [VOLTAGE_PROFILE_KEY, id]);
}
