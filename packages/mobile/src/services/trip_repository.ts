import { execAsync, execBatchAsync, initConnectionTables } from '@/db/database';
import { TRIPS_TABLE, TRIP_CHUNKS_TABLE } from '@/db/schema';
import type { TripChunk, TripMeta } from '@/lib/trip_format';

/** SPEC 0069 RF4 — a stored trip without its chunks. */
export interface StoredTripSummary {
  readonly id: number;
  readonly startedAt: number;
  readonly endedAt: number | null;
  readonly endReason: string | null;
  readonly bytes: number;
  readonly samples: number;
}

export interface StoredTrip {
  readonly summary: StoredTripSummary;
  readonly meta: TripMeta;
  readonly chunks: TripChunk[];
}

/** Port of the trip logger's storage (SQLite in the app, memory in tests and the simulated trip). */
export interface TripStore {
  createTrip(meta: TripMeta): Promise<number>;
  /** One batch: the chunk and the trip's running totals/meta, in one transaction. */
  appendChunk(tripId: number, seq: number, chunk: TripChunk, meta: TripMeta): Promise<void>;
  finishTrip(tripId: number, meta: TripMeta): Promise<void>;
  listTrips(): Promise<StoredTripSummary[]>;
  loadTrip(tripId: number): Promise<StoredTrip | null>;
  deleteTrips(ids: readonly number[]): Promise<void>;
  /** Trips left without `ended_at` by a crash or a killed app: ended now with reason `interrupted`. */
  closeOpenTrips(now: number): Promise<number>;
}

interface TripRow {
  id: number;
  started_at: number;
  ended_at: number | null;
  end_reason: string | null;
  meta_json: string;
  bytes: number;
  samples: number;
}

const toSummary = (r: TripRow): StoredTripSummary => ({
  id: r.id,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  endReason: r.end_reason,
  bytes: r.bytes,
  samples: r.samples
});

const metaJson = (meta: TripMeta): string => JSON.stringify(meta);

export const sqliteTripStore: TripStore = {
  async createTrip(meta) {
    await initConnectionTables();
    const res = await execAsync(`INSERT INTO ${TRIPS_TABLE} (started_at, meta_json) VALUES (?, ?)`, [meta.startedAt, metaJson(meta)]);
    if (res.insertId === undefined) throw new Error('trip insert returned no id');
    return res.insertId;
  },

  async appendChunk(tripId, seq, chunk, meta) {
    const payload = JSON.stringify(chunk);
    await execBatchAsync([
      { sql: `INSERT OR REPLACE INTO ${TRIP_CHUNKS_TABLE} (trip_id, seq, payload) VALUES (?, ?, ?)`, params: [tripId, seq, payload] },
      {
        sql: `UPDATE ${TRIPS_TABLE} SET meta_json = ?, bytes = bytes + ?, samples = samples + ? WHERE id = ?`,
        params: [metaJson(meta), payload.length, chunk.s.length, tripId]
      }
    ]);
  },

  async finishTrip(tripId, meta) {
    await execAsync(`UPDATE ${TRIPS_TABLE} SET ended_at = ?, end_reason = ?, meta_json = ? WHERE id = ?`, [
      meta.endedAt,
      meta.endReason,
      metaJson(meta),
      tripId
    ]);
  },

  async listTrips() {
    await initConnectionTables();
    const res = await execAsync(
      `SELECT id, started_at, ended_at, end_reason, meta_json, bytes, samples FROM ${TRIPS_TABLE} ORDER BY started_at DESC, id DESC`
    );
    return (res.rows._array as TripRow[]).map(toSummary);
  },

  async loadTrip(tripId) {
    await initConnectionTables();
    const res = await execAsync(
      `SELECT id, started_at, ended_at, end_reason, meta_json, bytes, samples FROM ${TRIPS_TABLE} WHERE id = ?`,
      [tripId]
    );
    const row = (res.rows._array as TripRow[])[0];
    if (!row) return null;
    const chunks = await execAsync(`SELECT payload FROM ${TRIP_CHUNKS_TABLE} WHERE trip_id = ? ORDER BY seq`, [tripId]);
    return {
      summary: toSummary(row),
      meta: JSON.parse(row.meta_json) as TripMeta,
      chunks: (chunks.rows._array as { payload: string }[]).map((c) => JSON.parse(c.payload) as TripChunk)
    };
  },

  async deleteTrips(ids) {
    if (ids.length === 0) return;
    await execBatchAsync(
      ids.flatMap((id) => [
        { sql: `DELETE FROM ${TRIP_CHUNKS_TABLE} WHERE trip_id = ?`, params: [id] },
        { sql: `DELETE FROM ${TRIPS_TABLE} WHERE id = ?`, params: [id] }
      ])
    );
  },

  async closeOpenTrips(now) {
    await initConnectionTables();
    const res = await execAsync(`UPDATE ${TRIPS_TABLE} SET ended_at = ?, end_reason = 'interrupted' WHERE ended_at IS NULL`, [now]);
    return res.rowsAffected ?? 0;
  }
};

/** In-memory TripStore: tests and the headless simulated trip. Same semantics as the SQLite one. */
export function createMemoryTripStore(): TripStore & { readonly writes: number } {
  const trips = new Map<number, { summary: StoredTripSummary; meta: TripMeta; chunks: Map<number, TripChunk> }>();
  let nextId = 1;
  let writes = 0;
  return {
    get writes() {
      return writes;
    },
    async createTrip(meta) {
      const id = nextId++;
      writes++;
      trips.set(id, { summary: { id, startedAt: meta.startedAt, endedAt: null, endReason: null, bytes: 0, samples: 0 }, meta, chunks: new Map() });
      return id;
    },
    async appendChunk(tripId, seq, chunk, meta) {
      const t = trips.get(tripId);
      if (!t) throw new Error(`no trip ${tripId}`);
      writes++;
      const copy = JSON.parse(JSON.stringify(chunk)) as TripChunk; // what SQLite would store
      t.chunks.set(seq, copy);
      t.meta = meta;
      t.summary = { ...t.summary, bytes: t.summary.bytes + JSON.stringify(chunk).length, samples: t.summary.samples + chunk.s.length };
    },
    async finishTrip(tripId, meta) {
      const t = trips.get(tripId);
      if (!t) return;
      writes++;
      t.meta = meta;
      t.summary = { ...t.summary, endedAt: meta.endedAt, endReason: meta.endReason };
    },
    async listTrips() {
      return [...trips.values()].map((t) => t.summary).sort((a, b) => b.startedAt - a.startedAt || b.id - a.id);
    },
    async loadTrip(tripId) {
      const t = trips.get(tripId);
      if (!t) return null;
      return { summary: t.summary, meta: t.meta, chunks: [...t.chunks.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c) };
    },
    async deleteTrips(ids) {
      for (const id of ids) trips.delete(id);
    },
    async closeOpenTrips(now) {
      let n = 0;
      for (const t of trips.values()) {
        if (t.summary.endedAt === null) {
          t.summary = { ...t.summary, endedAt: now, endReason: 'interrupted' };
          n++;
        }
      }
      return n;
    }
  };
}
