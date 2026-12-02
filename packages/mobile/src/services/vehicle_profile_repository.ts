import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { isVoltageProfileId, type VoltageProfileId } from '@/core/constants/voltage_profiles';

/** Auditoría P1-5 — perfil de tensión elegido (clave en app_meta; sin migración nueva). */
const VOLTAGE_PROFILE_KEY = 'voltage_profile';

/** null si no se ha elegido nunca o el valor guardado no es válido (se usa el defecto). */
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
