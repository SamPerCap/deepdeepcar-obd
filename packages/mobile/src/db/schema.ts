/**
 * SQLite schema for local sensor-reading persistence (SPEC 0007).
 * Shape changes go in as a new migration in db/migrations.ts (do not edit these DDL
 * for tables already published).
 */

/** Connection schema version = last migration of `db/migrations.ts` (PRAGMA user_version). A test ties it. */
export const SCHEMA_VERSION = 5; // v1 = baseline (Audit P1-8, 2026-11-29); v2 = history_events (UI step 3); v3 = unit_identifications (SPEC 0061); v4 = trips + trip_chunks (SPEC 0069); v5 = did_sweep_* (SPEC 0065)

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

/** Idempotent index for the history of one sensor (`storage.ts:getRecentReadings`). */
export const CREATE_DID_TIMESTAMP_INDEX_SQL = `
  CREATE INDEX IF NOT EXISTS idx_${READINGS_TABLE}_did_timestamp
  ON ${READINGS_TABLE} (did, timestamp);
`;

/** SPEC 0026: paired devices (RF0). address = natural key; numeric id for stable ordering. */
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

/** SPEC 0026: widgets pinned to the Home grid (RF5). `position` preserves pinning order. */
export const PINNED_WIDGETS_TABLE = 'pinned_widgets';
export const CREATE_PINNED_WIDGETS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${PINNED_WIDGETS_TABLE} (
    did TEXT PRIMARY KEY,
    position INTEGER NOT NULL
  );
`;

/**
 * Key-value app meta (configuration flags). Introduced to
 * tell "freshly installed" (no pins → show defaults) apart from "the user
 * unpinned everything on purpose" (no pins → leave empty). Generic for future flags.
 */
export const APP_META_TABLE = 'app_meta';
export const CREATE_APP_META_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${APP_META_TABLE} (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`;

/** SPEC 0028: catalog of discovered codes per vehicle/ECU. Natural key (vehicle_id, ecu_address, kind, id) = identityKey. */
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

/** SPEC 0029: structured on-device log. Autoincrement id = chronological insertion order. */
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

/** SPEC 0044: recorded sessions (trace header) and their frames. ON DELETE in code (purge/delete remove both). */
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

/** SPEC 0052: one point per health check and metric (per-start baseline to detect drift). */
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
 * UI evolution, step 3 (migration v2): History tab events that used to live only in
 * memory. kind = 'health_check' | 'dtc_read' | 'report'; summary_json = row summary;
 * payload_json = full result for the detail view (null in 'report': the PDF is not stored).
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

/**
 * SPEC 0061 (migration v3): identification card of each control unit found by discovery
 * (engine and gateway-routed units). One row per (vehicle, unit), replaced on every read;
 * fields_json = the fields the unit answered (part number, software version, ...).
 * A row also records that the unit is fitted, even when it answered no identification DID.
 */
export const UNIT_IDENTIFICATIONS_TABLE = 'unit_identifications';
export const CREATE_UNIT_IDENTIFICATIONS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${UNIT_IDENTIFICATIONS_TABLE} (
    vehicle_id TEXT NOT NULL,
    ecu_address TEXT NOT NULL,
    read_at INTEGER NOT NULL,
    fields_json TEXT NOT NULL,
    PRIMARY KEY (vehicle_id, ecu_address)
  );
`;

/**
 * SPEC 0069 RF4 — trip logging. One row per trip (meta_json = signals + scheduler, `TripMeta` without
 * the end fields), chunks of samples/events written in batches (payload = `TripChunk` JSON).
 * `bytes` = sum of chunk payload lengths (retention cap); `ended_at` null = in progress or interrupted.
 */
export const TRIPS_TABLE = 'trips';
export const CREATE_TRIPS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TRIPS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    end_reason TEXT,
    meta_json TEXT NOT NULL,
    bytes INTEGER NOT NULL DEFAULT 0,
    samples INTEGER NOT NULL DEFAULT 0
  );
`;
export const TRIP_CHUNKS_TABLE = 'trip_chunks';
export const CREATE_TRIP_CHUNKS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${TRIP_CHUNKS_TABLE} (
    trip_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    payload TEXT NOT NULL,
    PRIMARY KEY (trip_id, seq)
  );
`;

/**
 * SPEC 0065 RF3/RF4 — exploratory DID sweep. Progress per chunk (`done_until` = last DID probed),
 * every positive answer in full (hex, not truncated) and per-chunk NRC statistics (one row per run segment).
 */
export const DID_SWEEP_PROGRESS_TABLE = 'did_sweep_progress';
export const CREATE_DID_SWEEP_PROGRESS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${DID_SWEEP_PROGRESS_TABLE} (
    vehicle_id TEXT NOT NULL,
    ecu TEXT NOT NULL,
    range_start INTEGER NOT NULL,
    range_end INTEGER NOT NULL,
    done_until INTEGER NOT NULL,
    started_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (vehicle_id, ecu, range_start, range_end)
  );
`;
export const DID_SWEEP_HITS_TABLE = 'did_sweep_hits';
export const CREATE_DID_SWEEP_HITS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${DID_SWEEP_HITS_TABLE} (
    vehicle_id TEXT NOT NULL,
    ecu TEXT NOT NULL,
    did TEXT NOT NULL,
    bytes_hex TEXT NOT NULL,
    length INTEGER NOT NULL,
    session TEXT NOT NULL,
    first_seen_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    PRIMARY KEY (vehicle_id, ecu, did)
  );
`;
export const DID_SWEEP_CHUNKS_TABLE = 'did_sweep_chunks';
export const CREATE_DID_SWEEP_CHUNKS_TABLE_SQL = `
  CREATE TABLE IF NOT EXISTS ${DID_SWEEP_CHUNKS_TABLE} (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vehicle_id TEXT NOT NULL,
    ecu TEXT NOT NULL,
    range_start INTEGER NOT NULL,
    range_end INTEGER NOT NULL,
    n INTEGER NOT NULL,
    positive INTEGER NOT NULL,
    nrc_counts_json TEXT NOT NULL,
    no_response INTEGER NOT NULL,
    errors INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    at INTEGER NOT NULL
  );
`;
