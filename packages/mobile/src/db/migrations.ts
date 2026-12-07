import {
  CREATE_PAIRED_DEVICES_TABLE_SQL,
  CREATE_PAIRED_DEVICES_INDEX_SQL,
  CREATE_PINNED_WIDGETS_TABLE_SQL,
  CREATE_APP_META_TABLE_SQL,
  CREATE_DISCOVERED_CODES_TABLE_SQL,
  CREATE_DISCOVERED_CODES_INDEX_SQL,
  CREATE_APP_LOGS_TABLE_SQL,
  CREATE_APP_LOGS_INDEX_SQL,
  CREATE_RECORDING_SESSIONS_TABLE_SQL,
  CREATE_RECORDING_FRAMES_TABLE_SQL,
  CREATE_HEALTH_BASELINES_TABLE_SQL,
  CREATE_HISTORY_EVENTS_TABLE_SQL,
  CREATE_HISTORY_EVENTS_INDEX_SQL,
  CREATE_UNIT_IDENTIFICATIONS_TABLE_SQL,
  CREATE_TRIPS_TABLE_SQL,
  CREATE_TRIP_CHUNKS_TABLE_SQL,
  CREATE_DID_SWEEP_PROGRESS_TABLE_SQL,
  CREATE_DID_SWEEP_HITS_TABLE_SQL,
  CREATE_DID_SWEEP_CHUNKS_TABLE_SQL
} from '@/db/schema';

/**
 * Numbered schema migrations (audit 2026-11-29, P1-8). The applied version lives in
 * `PRAGMA user_version`. Rules: NEVER edit an already published migration; a schema change
 * = add a new entry at the end with `version` = previous + 1 (e.g. `ALTER TABLE … ADD COLUMN`).
 * v1 is the baseline with `IF NOT EXISTS`: on earlier installs (user_version 0, tables already
 * created) it is a no-op that only seals the version.
 */
export interface Migration {
  version: number;
  statements: string[];
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    statements: [
      CREATE_PAIRED_DEVICES_TABLE_SQL,
      CREATE_PAIRED_DEVICES_INDEX_SQL,
      CREATE_PINNED_WIDGETS_TABLE_SQL,
      CREATE_APP_META_TABLE_SQL,
      CREATE_DISCOVERED_CODES_TABLE_SQL,
      CREATE_DISCOVERED_CODES_INDEX_SQL,
      CREATE_APP_LOGS_TABLE_SQL,
      CREATE_APP_LOGS_INDEX_SQL,
      CREATE_RECORDING_SESSIONS_TABLE_SQL,
      CREATE_RECORDING_FRAMES_TABLE_SQL,
      CREATE_HEALTH_BASELINES_TABLE_SQL
    ]
  },
  {
    // UI evolution, step 3: checks, fault readings and reports for the History tab.
    version: 2,
    statements: [CREATE_HISTORY_EVENTS_TABLE_SQL, CREATE_HISTORY_EVENTS_INDEX_SQL]
  },
  {
    // SPEC 0061: identification card (and presence) of every control unit found by discovery.
    version: 3,
    statements: [CREATE_UNIT_IDENTIFICATIONS_TABLE_SQL]
  },
  {
    // SPEC 0069: trip logging (every supported sensor over a drive), written in chunks.
    version: 4,
    statements: [CREATE_TRIPS_TABLE_SQL, CREATE_TRIP_CHUNKS_TABLE_SQL]
  },
  {
    // SPEC 0065: exploratory DID sweep (resumable progress, raw hits, per-chunk statistics).
    version: 5,
    statements: [CREATE_DID_SWEEP_PROGRESS_TABLE_SQL, CREATE_DID_SWEEP_HITS_TABLE_SQL, CREATE_DID_SWEEP_CHUNKS_TABLE_SQL]
  }
];

/** Highest version known to this binary. */
export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Pending migrations for a DB at `current`, in order. Throws if the list is not
 * consecutive from 1 (programming error) or if the DB is newer than the binary (downgrade).
 */
export function pendingMigrations(current: number, migrations: readonly Migration[] = MIGRATIONS): Migration[] {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`migrations must be consecutive from 1 (index ${i} has v${m.version})`);
  });
  const latest = migrations.length;
  if (current > latest) throw new Error(`database schema v${current} is newer than app (v${latest})`);
  return migrations.filter((m) => m.version > current);
}
