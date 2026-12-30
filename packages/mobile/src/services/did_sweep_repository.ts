import { guestReason } from '@/services/car_data_guard';
import { execAsync, execBatchAsync, initConnectionTables, type BatchStatement } from '@/db/database';
import { DID_SWEEP_CHUNKS_TABLE, DID_SWEEP_HITS_TABLE, DID_SWEEP_PROGRESS_TABLE } from '@/db/schema';
import { hitsToCodes, type SweepChunkRecord, type SweepSession } from '@/application/services/did_sweep_record';
import type { SweepProgress } from '@/application/services/did_sweep_plan';
import { mergeCodes } from '@/application/services/code_merge';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { loadDiscoveryReport, saveDiscoveryReport } from '@/services/discovery_repository';

/** SPEC 0065 RF3/RF4 — SQLite storage of the exploratory DID sweep. */

/** One row of each table as the bundle exports it (RF5). */
export interface SweepRunRow {
  readonly ecu: string;
  readonly start: number;
  readonly end: number;
  readonly doneUntil: number;
  readonly startedAt: number;
  readonly updatedAt: number;
}
export interface SweepChunkRow {
  readonly ecu: string;
  readonly start: number;
  readonly end: number;
  readonly n: number;
  readonly positive: number;
  readonly nrcCounts: Record<string, number>;
  readonly noResponse: number;
  readonly errors: number;
  readonly durationMs: number;
  readonly at: number;
}
export interface SweepHitRow {
  readonly ecu: string;
  readonly did: string;
  readonly hex: string;
  readonly length: number;
  readonly session: SweepSession;
  readonly firstSeenAt: number;
  readonly lastSeenAt: number;
}
export interface SweepExport {
  readonly runs: SweepRunRow[];
  readonly chunks: SweepChunkRow[];
  readonly hits: SweepHitRow[];
}

/**
 * Pure: the statements of one chunk record, applied in one transaction. Upserts are written as
 * INSERT OR IGNORE + UPDATE (no `ON CONFLICT … DO UPDATE`: older Android SQLite lacks it).
 * Progress keeps its first `started_at`; a hit keeps its `first_seen_at`.
 */
export function chunkStatements(r: SweepChunkRecord): BatchStatement[] {
  const progressKey = [r.vehicleId, r.ecu, r.start, r.end];
  const out: BatchStatement[] = [
    {
      sql: `INSERT OR IGNORE INTO ${DID_SWEEP_PROGRESS_TABLE} (vehicle_id, ecu, range_start, range_end, done_until, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      params: [...progressKey, r.doneUntil, r.at, r.at]
    },
    {
      sql: `UPDATE ${DID_SWEEP_PROGRESS_TABLE} SET done_until = ?, updated_at = ? WHERE vehicle_id = ? AND ecu = ? AND range_start = ? AND range_end = ?`,
      params: [r.doneUntil, r.at, ...progressKey]
    },
    {
      sql: `INSERT INTO ${DID_SWEEP_CHUNKS_TABLE} (vehicle_id, ecu, range_start, range_end, n, positive, nrc_counts_json, no_response, errors, duration_ms, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [...progressKey, r.stats.n, r.stats.positive, JSON.stringify(r.stats.nrcCounts), r.stats.noResponse, r.stats.errors, r.stats.durationMs, r.at]
    }
  ];
  for (const h of r.hits) {
    out.push(
      {
        sql: `INSERT OR IGNORE INTO ${DID_SWEEP_HITS_TABLE} (vehicle_id, ecu, did, bytes_hex, length, session, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [r.vehicleId, h.ecu, h.did, h.bytesHex, h.length, h.session, r.at, r.at]
      },
      {
        sql: `UPDATE ${DID_SWEEP_HITS_TABLE} SET bytes_hex = ?, length = ?, session = ?, last_seen_at = ? WHERE vehicle_id = ? AND ecu = ? AND did = ?`,
        params: [h.bytesHex, h.length, h.session, r.at, r.vehicleId, h.ecu, h.did]
      }
    );
  }
  return out;
}

/** RF4: the chunk's hits join its unit's discovery report (shown in «Sensores» as unidentified codes); never downgrades. */
async function mergeHitsIntoDiscovery(r: SweepChunkRecord): Promise<void> {
  if (r.hits.length === 0) return;
  const previous = await loadDiscoveryReport(r.vehicleId, r.ecu);
  const merged = mergeCodes(previous?.codes ?? [], hitsToCodes(r.hits));
  await saveDiscoveryReport(DiscoveryReport.create(r.vehicleId, r.ecu, merged));
}

export async function saveSweepChunk(r: SweepChunkRecord): Promise<void> {
  if (guestReason() !== null) return;
  await initConnectionTables();
  await execBatchAsync(chunkStatements(r));
  await mergeHitsIntoDiscovery(r);
}

interface ProgressDbRow {
  ecu: string;
  range_start: number;
  range_end: number;
  done_until: number;
  started_at: number;
  updated_at: number;
}
interface ChunkDbRow {
  ecu: string;
  range_start: number;
  range_end: number;
  n: number;
  positive: number;
  nrc_counts_json: string;
  no_response: number;
  errors: number;
  duration_ms: number;
  at: number;
}
interface HitDbRow {
  ecu: string;
  did: string;
  bytes_hex: string;
  length: number;
  session: string;
  first_seen_at: number;
  last_seen_at: number;
}

export const toRunRow = (r: ProgressDbRow): SweepRunRow => ({
  ecu: r.ecu,
  start: r.range_start,
  end: r.range_end,
  doneUntil: r.done_until,
  startedAt: r.started_at,
  updatedAt: r.updated_at
});

function parseCounts(json: string): Record<string, number> {
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === 'object' ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export const toChunkRow = (r: ChunkDbRow): SweepChunkRow => ({
  ecu: r.ecu,
  start: r.range_start,
  end: r.range_end,
  n: r.n,
  positive: r.positive,
  nrcCounts: parseCounts(r.nrc_counts_json),
  noResponse: r.no_response,
  errors: r.errors,
  durationMs: r.duration_ms,
  at: r.at
});

export const toHitRow = (r: HitDbRow): SweepHitRow => ({
  ecu: r.ecu,
  did: r.did,
  hex: r.bytes_hex,
  length: r.length,
  session: r.session === '03' ? '03' : '01',
  firstSeenAt: r.first_seen_at,
  lastSeenAt: r.last_seen_at
});

/** RF3: resume state. Throws on SQL failure (the sweep must not start blind and redo everything). */
export async function loadSweepProgress(vehicleId: string): Promise<SweepProgress[]> {
  await initConnectionTables();
  const res = await execAsync(
    `SELECT ecu, range_start, range_end, done_until, started_at, updated_at FROM ${DID_SWEEP_PROGRESS_TABLE} WHERE vehicle_id = ? ORDER BY ecu, range_start`,
    [vehicleId]
  );
  return (res.rows._array as ProgressDbRow[]).map(toRunRow);
}

/** RF5: everything the sweep stored for the vehicle (no cap). */
export async function loadSweepExport(vehicleId: string): Promise<SweepExport> {
  await initConnectionTables();
  const q = async <T>(sql: string): Promise<T[]> => (await execAsync(sql, [vehicleId])).rows._array as T[];
  const runs = await q<ProgressDbRow>(
    `SELECT ecu, range_start, range_end, done_until, started_at, updated_at FROM ${DID_SWEEP_PROGRESS_TABLE} WHERE vehicle_id = ? ORDER BY ecu, range_start`
  );
  const chunks = await q<ChunkDbRow>(
    `SELECT ecu, range_start, range_end, n, positive, nrc_counts_json, no_response, errors, duration_ms, at FROM ${DID_SWEEP_CHUNKS_TABLE} WHERE vehicle_id = ? ORDER BY id`
  );
  const hits = await q<HitDbRow>(
    `SELECT ecu, did, bytes_hex, length, session, first_seen_at, last_seen_at FROM ${DID_SWEEP_HITS_TABLE} WHERE vehicle_id = ? ORDER BY ecu, did`
  );
  return { runs: runs.map(toRunRow), chunks: chunks.map(toChunkRow), hits: hits.map(toHitRow) };
}

/**
 * SPEC 0071 RF6: «Reiniciar» a unit — its progress and chunk statistics are deleted, so the next run
 * sweeps it again; its hits stay (they are discovered data, refreshed on the next answer).
 */
export async function resetSweepUnit(vehicleId: string, ecu: string): Promise<void> {
  await initConnectionTables();
  await execBatchAsync([
    { sql: `DELETE FROM ${DID_SWEEP_PROGRESS_TABLE} WHERE vehicle_id = ? AND ecu = ?`, params: [vehicleId, ecu.toUpperCase()] },
    { sql: `DELETE FROM ${DID_SWEEP_CHUNKS_TABLE} WHERE vehicle_id = ? AND ecu = ?`, params: [vehicleId, ecu.toUpperCase()] }
  ]);
}
