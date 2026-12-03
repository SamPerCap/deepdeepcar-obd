import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { logWarn } from '@/lib/logger';

/** UI step 4: Explorer favourites (JSON in app_meta; no new migration). */
const FAVORITES_KEY = 'explorer_favorites';
/** SPEC 0058: non-engine keys carry their ECU address (`DID:0030@7E1`, SPEC 0057). */
const KEY_PATTERN = /^(PID|DID):[0-9A-F]+(@[0-9A-F]{3})?$/;

/** Saved list; [] if none or on error. Never throws. */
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

/** Write-through; a failure is logged and the UI continues with the in-memory state. */
export async function saveExplorerFavorites(keys: readonly string[]): Promise<void> {
  try {
    await initConnectionTables();
    await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [FAVORITES_KEY, JSON.stringify(keys)]);
  } catch (error) {
    logWarn('explorer_favorites', 'save failed', { error: String(error) });
  }
}
