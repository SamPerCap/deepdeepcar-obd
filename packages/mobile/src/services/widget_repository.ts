import { execAsync, initConnectionTables } from '@/db/database';
import { PINNED_WIDGETS_TABLE, APP_META_TABLE } from '@/db/schema';
import { DEFAULT_PINNED, sanitizePinned, defaultPinnedRefs, dropRejectedPins } from '@/lib/sensor_display_catalog';
import { rejectedRefs } from '@/lib/identify_codes';
import { loadDiscoveryReport, loadDiscoveryReports } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { loadIdentifiedCatalog } from '@/services/identified_catalog';
import { logWarn } from '@/lib/logger';

/**
 * Flag in app_meta: set to '1' the first time the user saves pins.
 * Distinguishes "freshly installed" (no rows → show defaults) from "the user
 * unpinned everything on purpose" (no rows, but configured → leave empty). Without
 * this flag, unpinning everything and reopening restored the defaults.
 */
const PINS_CONFIGURED_KEY = 'pins_configured';

/** Logs a persistence failure without ever throwing (keeps the UI alive). */
function logWidgetError(op: string, err: unknown): void {
  logWarn('widget_repository', `${op} failed; degrading to in-memory`, { error: String(err) });
}

interface PinnedRow {
  did: string;
}

/** True if the user has ever saved pins (flag persisted in app_meta). */
async function pinsConfigured(): Promise<boolean> {
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [PINS_CONFIGURED_KEY]);
  return result.rows.length > 0;
}

/**
 * Refs rejected in the persisted discovery: the engine's, plus (SPEC 0062) every other unit's, whose
 * catalog codes can be pinned now. Empty if none or on error; a failure loading the units keeps the engine's.
 */
async function loadRejectedRefs(): Promise<ReadonlySet<string>> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    const rejected = new Set(report ? rejectedRefs(report.codes) : []);
    try {
      const others = (await loadDiscoveryReports(LOCAL_VEHICLE_ID)).filter((r) => r.ecuAddress !== DEFAULT_ECU_ADDRESS);
      for (const r of others) for (const ref of rejectedRefs(r.codes)) rejected.add(ref);
    } catch {
      // the engine's list is still valid
    }
    return rejected;
  } catch {
    return new Set();
  }
}

/**
 * Reads the pins (ORDER BY position), migrates the legacy format 'IDE00193' →
 * 'DID:0093' (RF4/CA4) and filters to renderable refs. If the user has
 * ever configured pins (flag) OR there are rows, the saved list is
 * authoritative EVEN if empty (unpinned everything). Only on a fresh install
 * (no flag and no rows) does it fall back to the vehicle default. Error → DEFAULT_PINNED.
 * Nunca lanza.
 */
export async function loadPinnedWidgets(): Promise<string[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT did FROM ${PINNED_WIDGETS_TABLE} ORDER BY position ASC`
    );
    const stored = (result.rows._array as PinnedRow[]).map((r) => r.did);
    const sanitized = sanitizePinned(stored);
    // A pin the ECU rejected in discovery never reads: drop it (e.g. the old VAG HVAC defaults).
    const valid = sanitized.length > 0 ? dropRejectedPins(sanitized, await loadRejectedRefs()) : sanitized;
    // Configured (flag or rows present) → respect the user's choice, even if empty,
    // unless every pin was rejected by the car: then fall back to the vehicle default.
    const allRejected = sanitized.length > 0 && valid.length === 0;
    if (!allRejected && (stored.length > 0 || (await pinsConfigured()))) {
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
 * Persists the list (DELETE + INSERT by position) and sets the "configured" flag
 * so an empty list survives restart (does not go back to the defaults).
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
