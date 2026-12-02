import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { logWarn } from '@/lib/logger';

/** UI paso 4: favoritos del Explorador (JSON en app_meta; sin migración nueva). */
const FAVORITES_KEY = 'explorer_favorites';
const KEY_PATTERN = /^(PID|DID):[0-9A-F]+$/;

/** Lista guardada; [] si no hay o ante error. Nunca lanza. */
export async function loadExplorerFavorites(): Promise<string[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [FAVORITES_KEY]);
    const raw = (result.rows._array[0] as { value: string } | undefined)?.value;
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string' && KEY_PATTERN.test(k)) : [];
  } catch (error) {
    logWarn('explorer_favorites', 'load failed', { error: String(error) });
    return [];
  }
}

/** Write-through; un fallo se loguea y la UI sigue con el estado en memoria. */
export async function saveExplorerFavorites(keys: readonly string[]): Promise<void> {
  try {
    await initConnectionTables();
    await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [FAVORITES_KEY, JSON.stringify(keys)]);
  } catch (error) {
    logWarn('explorer_favorites', 'save failed', { error: String(error) });
  }
}
