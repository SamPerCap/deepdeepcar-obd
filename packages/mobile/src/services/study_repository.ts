import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';
import { mergeStudyRecord, parseStudyRecord, type StudyEntry, type StudyRecord } from '@/lib/study_plan';
import { sqliteTripStore, type StoredTrip, type TripStore } from '@/services/trip_repository';

/**
 * SPEC 0083 RF5 — what the app already knows about the unknown codes (reads, and whether the value ever
 * changed), as one JSON row of app_meta. It only decides which codes a study trip reads first, so a
 * failure here never stops a trip.
 */
const STUDY_KEY = 'study_codes';

/** Reads and changes of the uncatalogued signals of a stored trip. */
export function recordFromTrip(trip: Pick<StoredTrip, 'meta' | 'chunks'>): StudyRecord {
  const seen = new Map<number, { n: number; first: number | string; changed: boolean }>();
  for (const chunk of trip.chunks) {
    for (const [sig, , raw] of chunk.s) {
      const e = seen.get(sig);
      if (!e) seen.set(sig, { n: 1, first: raw, changed: false });
      else {
        e.n++;
        e.changed = e.changed || raw !== e.first;
      }
    }
  }
  const out: Record<string, StudyEntry> = {};
  for (const [sig, e] of seen) {
    const signal = trip.meta.signals[sig];
    if (signal && signal.decode === null) out[signal.ref] = { n: e.n, changed: e.changed };
  }
  return out;
}

async function seedFromTrips(store: TripStore): Promise<StudyRecord> {
  let record: StudyRecord = {};
  for (const { id } of await store.listTrips()) {
    try {
      const trip = await store.loadTrip(id); // one at a time: a long trip takes several MB
      if (trip) record = mergeStudyRecord(record, recordFromTrip(trip));
    } catch (error) {
      logWarn('study_repository', 'stored trip skipped', { tripId: id, ...errorMeta(error) });
    }
  }
  return record;
}

const save = (record: StudyRecord): Promise<unknown> =>
  execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [STUDY_KEY, JSON.stringify(record)]);

/** The record; the first time it is built from the stored trips and saved. Never throws ({} on failure). */
export async function loadStudyRecord(store: TripStore = sqliteTripStore): Promise<StudyRecord> {
  try {
    await initConnectionTables();
    const res = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [STUDY_KEY]);
    const row = res.rows._array[0] as { value?: string } | undefined;
    if (row) return parseStudyRecord(row.value);
    const seeded = await seedFromTrips(store);
    await save(seeded);
    return seeded;
  } catch (error) {
    logWarn('study_repository', 'study record unavailable', errorMeta(error));
    return {};
  }
}

/** Adds what a study trip learnt. Never throws. */
export async function addToStudyRecord(learnt: StudyRecord): Promise<void> {
  try {
    await save(mergeStudyRecord(await loadStudyRecord(), learnt));
  } catch (error) {
    logWarn('study_repository', 'study record not saved', errorMeta(error));
  }
}
