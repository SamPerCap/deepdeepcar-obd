import { execAsync, initConnectionTables } from '@/db/database';
import { PINNED_WIDGETS_TABLE, APP_META_TABLE } from '@/db/schema';
import { DEFAULT_PINNED, sanitizePinned, defaultPinnedRefs } from '@/lib/sensor_display_catalog';
import { loadIdentifiedCatalog } from '@/services/identified_catalog';
import { logWarn } from '@/lib/logger';

/**
 * Flag en app_meta: se pone a '1' la primera vez que el usuario guarda pins.
 * Distingue "recién instalado" (sin filas → mostrar defaults) de "el usuario
 * desancló todo a propósito" (sin filas, pero configurado → dejar vacío). Sin
 * este flag, desanclar todo y reabrir reponía los defaults.
 */
const PINS_CONFIGURED_KEY = 'pins_configured';

/** Logs a persistence failure without ever throwing (keeps the UI alive). */
function logWidgetError(op: string, err: unknown): void {
  logWarn('widget_repository', `${op} failed; degrading to in-memory`, { error: String(err) });
}

interface PinnedRow {
  did: string;
}

/** True si el usuario ya ha guardado pins alguna vez (flag persistido en app_meta). */
async function pinsConfigured(): Promise<boolean> {
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [PINS_CONFIGURED_KEY]);
  return result.rows.length > 0;
}

/**
 * Lee los pins (ORDER BY position), migra el formato legado 'IDE00193' →
 * 'DID:0093' (RF4/CA4) y filtra a refs renderizables. Si el usuario ya
 * configuró pins alguna vez (flag) O hay filas, la lista guardada es
 * autoritativa AUNQUE quede vacía (desancló todo). Solo en instalación nueva
 * (sin flag y sin filas) se cae al default del vehículo. Error → DEFAULT_PINNED.
 * Nunca lanza.
 */
export async function loadPinnedWidgets(): Promise<string[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT did FROM ${PINNED_WIDGETS_TABLE} ORDER BY position ASC`
    );
    const stored = (result.rows._array as PinnedRow[]).map((r) => r.did);
    const valid = sanitizePinned(stored);
    // Configurado (flag o filas presentes) → respetar la elección del usuario, aun vacía.
    if (stored.length > 0 || (await pinsConfigured())) {
      return valid;
    }
    const catalog = await loadIdentifiedCatalog();
    return defaultPinnedRefs(catalog.sensors);
  } catch (err) {
    logWidgetError('loadPinnedWidgets', err);
    return [...DEFAULT_PINNED];
  }
}

/**
 * Persiste la lista (DELETE + INSERT por posición) y marca el flag "configurado"
 * para que una lista vacía sobreviva al reinicio (no vuelva a los defaults).
 * Nunca lanza.
 */
export async function savePinnedWidgets(dids: string[]): Promise<void> {
  try {
    await initConnectionTables();
    await execAsync(`DELETE FROM ${PINNED_WIDGETS_TABLE}`);
    for (let i = 0; i < dids.length; i++) {
      await execAsync(
        `INSERT INTO ${PINNED_WIDGETS_TABLE} (did, position) VALUES (?, ?)`,
        [dids[i], i]
      );
    }
    await execAsync(
      `INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`,
      [PINS_CONFIGURED_KEY, '1']
    );
  } catch (err) {
    logWidgetError('savePinnedWidgets', err);
  }
}
