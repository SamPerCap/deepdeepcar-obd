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
  CREATE_HISTORY_EVENTS_INDEX_SQL
} from '@/db/schema';

/**
 * Migraciones de esquema numeradas (auditoría 2026-11-29, P1-8). La versión aplicada vive en
 * `PRAGMA user_version`. Reglas: NUNCA editar una migración ya publicada; un cambio de esquema
 * = añadir una entrada nueva al final con `version` = anterior + 1 (p. ej. `ALTER TABLE … ADD COLUMN`).
 * La v1 es la línea base con `IF NOT EXISTS`: en instalaciones previas (user_version 0, tablas ya
 * creadas) es un no-op que solo sella la versión.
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
    // Evolución de UI, paso 3: chequeos, lecturas de averías e informes para el Historial.
    version: 2,
    statements: [CREATE_HISTORY_EVENTS_TABLE_SQL, CREATE_HISTORY_EVENTS_INDEX_SQL]
  }
];

/** Versión más alta conocida por este binario. */
export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

/**
 * Migraciones pendientes para una BD en `current`, en orden. Lanza si la lista no es
 * consecutiva desde 1 (error de programación) o si la BD es más nueva que el binario (downgrade).
 */
export function pendingMigrations(current: number, migrations: readonly Migration[] = MIGRATIONS): Migration[] {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) throw new Error(`migrations must be consecutive from 1 (index ${i} has v${m.version})`);
  });
  const latest = migrations.length;
  if (current > latest) throw new Error(`database schema v${current} is newer than app (v${latest})`);
  return migrations.filter((m) => m.version > current);
}
