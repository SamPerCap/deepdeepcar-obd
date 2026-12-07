import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { decodeLivePins, encodeLivePins, migrateLegacyPins, withLarge, type LivePins, type LivePinsRecord } from '@/lib/live_pins';
import { DEFAULT_PINNED } from '@/lib/sensor_display_catalog';
import { logInfo, logWarn } from '@/lib/logger';
import { loadExplorerFavorites } from '@/services/explorer_favorites_repository';
import { readLegacyPins, resolvePinnedRefs } from '@/services/widget_repository';

/** SPEC 0074: one record for «Fijar en En vivo» (JSON in app_meta; no schema migration). */
export const LIVE_PINS_KEY = 'live_pins';

async function readRecord(): Promise<LivePinsRecord | null> {
  const result = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [LIVE_PINS_KEY]);
  return decodeLivePins((result.rows._array[0] as { value: string } | undefined)?.value);
}

async function writeRecord(record: LivePins | LivePinsRecord): Promise<void> {
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [LIVE_PINS_KEY, encodeLivePins(record)]);
}

/**
 * The stored record; on first run (absent or malformed) it is migrated once from the pre-0074
 * pins table and favourites key, which are left untouched (rollback safety).
 */
async function loadRecord(): Promise<LivePinsRecord> {
  const stored = await readRecord();
  if (stored) return stored;
  // An unreadable pins table throws (→ in-memory defaults): a partial migration would lose those pins.
  const record = migrateLegacyPins(await readLegacyPins(), await loadExplorerFavorites());
  try {
    await writeRecord(record);
  } catch (error) {
    // The migrated lists are still shown; the next change saves them (legacy data stays as it is).
    logWarn('live_pins', 'could not save the migrated record', { error: String(error) });
  }
  logInfo('live_pins', 'migrated legacy pins and favourites', {
    large: record.large?.length ?? null,
    small: record.small.length
  });
  return record;
}

/** `persisted: false` = the stored pins could not be read: changes must stay in memory (never overwrite them). */
export type LoadedLivePins = LivePins & { readonly persisted: boolean };

/** Large pins resolved (legacy format, rejected by the car, defaults when never configured). Never throws. */
export async function loadLivePins(): Promise<LoadedLivePins> {
  try {
    await initConnectionTables();
    const record = await loadRecord();
    return { ...withLarge(record, await resolvePinnedRefs(record.large)), persisted: true };
  } catch (error) {
    logWarn('live_pins', 'load failed; defaults in memory only', { error: String(error) });
    return { large: [...DEFAULT_PINNED], small: [], persisted: false };
  }
}

/** Write-through; a failure is logged and the UI continues with the in-memory state. */
export async function saveLivePins(pins: LivePins): Promise<void> {
  try {
    await initConnectionTables();
    await writeRecord(pins);
  } catch (error) {
    logWarn('live_pins', 'save failed', { error: String(error) });
  }
}
