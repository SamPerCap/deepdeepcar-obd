/**
 * SQLite schema for local sensor-reading persistence (SPEC 0007).
 * Los cambios de forma van como migración nueva en db/migrations.ts (no editar estos DDL
 * para tablas ya publicadas).
 */

/** Versión del esquema de conexión = última migración de `db/migrations.ts` (PRAGMA user_version). Test lo ata. */
export const SCHEMA_VERSION = 2; // v1 = línea base (P1-8, 2026-11-29); v2 = history_events (UI paso 3)

/** Name of the on-device SQLite database file. */
export const DB_NAME = 'coche.db';

/** Name of the readings table. */
export const READINGS_TABLE = 'sensor_readings';

/**
 * Idempotent DDL: creates the readings table if absent.
 * `timestamp` is epoch **milliseconds** (`Date.now()`), not seconds.
 * Every column is NOT NULL — we never persist partial/garbage rows.
 */
export const CREATE_READINGS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${READINGS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    did TEXT NOT NULL,
    value REAL NOT NULL,
    unit TEXT NOT NULL,
    timestamp INTEGER NOT NULL
  );
`;

/** Idempotent index on `timestamp` (speeds up ordered reads + retention cleanup). */
export const CREATE_TIMESTAMP_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${READINGS_TABLE}_timestamp
  ON ${READINGS_TABLE} (timestamp);
`;

/** SPEC 0026: dispositivos emparejados (RF0). address = clave natural; id numérico para orden estable. */
export const PAIRED_DEVICES_TABLE = 'paired_devices';
export const CREATE_PAIRED_DEVICES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PAIRED_DEVICES_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    address TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    last_connected_at INTEGER NOT NULL
  );
`;
export const CREATE_PAIRED_DEVICES_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${PAIRED_DEVICES_TABLE}_last_connected
  ON ${PAIRED_DEVICES_TABLE} (last_connected_at);
`;

/** SPEC 0026: widgets anclados al grid de Home (RF5). `position` preserva el orden de anclaje. */
export const PINNED_WIDGETS_TABLE = 'pinned_widgets';
export const CREATE_PINNED_WIDGETS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PINNED_WIDGETS_TABLE} (
    did TEXT PRIMARY KEY,
    position INTEGER NOT NULL
  );
`;

/**
 * Meta clave-valor de la app (flags de configuración). Introducida para
 * distinguir "recién instalado" (sin pins → mostrar defaults) de "el usuario
 * desancló todo a propósito" (sin pins → dejar vacío). Genérica para futuros flags.
 */
export const APP_META_TABLE = 'app_meta';
export const CREATE_APP_META_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${APP_META_TABLE} (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

/** SPEC 0028: catálogo de códigos descubiertos por vehículo/ECU. Clave natural (vehicle_id, ecu_address, kind, id) = identityKey. */
export const DISCOVERED_CODES_TABLE = 'discovered_codes';
export const CREATE_DISCOVERED_CODES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${DISCOVERED_CODES_TABLE} (
    vehicle_id TEXT NOT NULL,
    ecu_address TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    status TEXT NOT NULL,
    payload_length INTEGER,
    sample_bytes TEXT,
    nrc INTEGER,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (vehicle_id, ecu_address, kind, id)
  );
`;
export const CREATE_DISCOVERED_CODES_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${DISCOVERED_CODES_TABLE}_lookup
  ON ${DISCOVERED_CODES_TABLE} (vehicle_id, ecu_address);
`;

/** SPEC 0029: registro estructurado on-device. id autoincremental = orden cronológico de inserción. */
export const APP_LOGS_TABLE = 'app_logs';
export const CREATE_APP_LOGS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${APP_LOGS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level TEXT NOT NULL,
    tag TEXT NOT NULL,
    message TEXT NOT NULL,
    meta TEXT,
    timestamp INTEGER NOT NULL
  );
`;
export const CREATE_APP_LOGS_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${APP_LOGS_TABLE}_timestamp
  ON ${APP_LOGS_TABLE} (timestamp);
`;

/** SPEC 0044: sesiones grabadas (cabecera de traza) y sus frames. ON DELETE en código (purga/borrado borran ambos). */
export const RECORDING_SESSIONS_TABLE = 'recording_sessions';
export const CREATE_RECORDING_SESSIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${RECORDING_SESSIONS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    frame_count INTEGER NOT NULL DEFAULT 0,
    header_json TEXT NOT NULL
  );
`;
export const RECORDING_FRAMES_TABLE = 'recording_frames';
export const CREATE_RECORDING_FRAMES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${RECORDING_FRAMES_TABLE} (
    session_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    t_ms INTEGER NOT NULL,
    dir TEXT NOT NULL,
    hex TEXT NOT NULL,
    PRIMARY KEY (session_id, seq)
  );
`;

/** SPEC 0052: un punto por chequeo de salud y métrica (línea base por arranque para detectar deriva). */
export const HEALTH_BASELINES_TABLE = 'health_baselines';
export const CREATE_HEALTH_BASELINES_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${HEALTH_BASELINES_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL,
    metric TEXT NOT NULL,
    value REAL NOT NULL
  );
`;

/**
 * Evolución de UI, paso 3 (migración v2): eventos de la pestaña Historial que antes solo vivían en
 * memoria. kind = 'health_check' | 'dtc_read' | 'report'; summary_json = resumen de la fila;
 * payload_json = resultado completo para el detalle (null en 'report': el PDF no se guarda).
 */
export const HISTORY_EVENTS_TABLE = 'history_events';
export const CREATE_HISTORY_EVENTS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${HISTORY_EVENTS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    summary_json TEXT NOT NULL,
    payload_json TEXT
  );
`;
export const CREATE_HISTORY_EVENTS_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${HISTORY_EVENTS_TABLE}_created
  ON ${HISTORY_EVENTS_TABLE} (created_at);
`;
