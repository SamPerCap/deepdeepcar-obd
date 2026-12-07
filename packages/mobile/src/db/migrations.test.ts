import { MIGRATIONS, LATEST_SCHEMA_VERSION, pendingMigrations, type Migration } from './migrations';
import { SCHEMA_VERSION } from './schema';

const m = (version: number): Migration => ({ version, statements: [`-- v${version}`] });

describe('pendingMigrations', () => {
  it('returns every migration for a fresh database (user_version 0)', () => {
    expect(pendingMigrations(0, [m(1), m(2), m(3)]).map((x) => x.version)).toEqual([1, 2, 3]);
  });
  it('returns only the newer ones for a partially migrated database', () => {
    expect(pendingMigrations(2, [m(1), m(2), m(3)]).map((x) => x.version)).toEqual([3]);
  });
  it('returns nothing when already at the latest version', () => {
    expect(pendingMigrations(3, [m(1), m(2), m(3)])).toEqual([]);
  });
  it('throws on a database newer than the app (downgrade)', () => {
    expect(() => pendingMigrations(4, [m(1), m(2), m(3)])).toThrow(/newer/);
  });
  it('throws on a gap or reordering in the migration list', () => {
    expect(() => pendingMigrations(0, [m(1), m(3)])).toThrow(/consecutive/);
    expect(() => pendingMigrations(0, [m(2), m(1)])).toThrow(/consecutive/);
  });
});

describe('MIGRATIONS (real list)', () => {
  it('is consecutive and SCHEMA_VERSION tracks the latest', () => {
    expect(() => pendingMigrations(0)).not.toThrow();
    expect(SCHEMA_VERSION).toBe(LATEST_SCHEMA_VERSION);
  });
  it('v1 baseline is idempotent (IF NOT EXISTS) so pre-migration installs upgrade cleanly', () => {
    for (const sql of MIGRATIONS[0].statements) expect(sql).toMatch(/IF NOT EXISTS/);
    expect(MIGRATIONS[0].statements).toHaveLength(11);
  });
});

describe('v2 (UI step 3): history_events', () => {
  it('creates the table and its index idempotently', () => {
    const v2 = MIGRATIONS.find((x) => x.version === 2)!;
    expect(v2.statements.join('\n')).toMatch(/CREATE TABLE IF NOT EXISTS history_events/);
    expect(v2.statements.join('\n')).toMatch(/CREATE INDEX IF NOT EXISTS idx_history_events_created/);
    expect(pendingMigrations(1).map((x) => x.version)).toEqual([2, 3, 4, 5]);
  });
});

describe('v3 (SPEC 0061): unit_identifications', () => {
  it('creates one row per (vehicle, unit) idempotently and is the next step from v2', () => {
    const v3 = MIGRATIONS.find((x) => x.version === 3)!;
    const sql = v3.statements.join('\n');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS unit_identifications/);
    expect(sql).toMatch(/PRIMARY KEY \(vehicle_id, ecu_address\)/);
    expect(pendingMigrations(2).map((x) => x.version)).toEqual([3, 4, 5]);
  });
});

describe('v4 (SPEC 0069): trips + trip_chunks', () => {
  it('creates both tables idempotently and is the only step from v3', () => {
    const v4 = MIGRATIONS.find((x) => x.version === 4)!;
    const sql = v4.statements.join('\n');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS trips/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS trip_chunks/);
    expect(sql).toMatch(/PRIMARY KEY \(trip_id, seq\)/);
    expect(pendingMigrations(3).map((x) => x.version)).toEqual([4, 5]);
  });
});

describe('v5 (SPEC 0065): exploratory DID sweep tables', () => {
  it('creates progress, hits and chunk statistics idempotently and is the only step from v4', () => {
    const v5 = MIGRATIONS.find((x) => x.version === 5)!;
    const sql = v5.statements.join('\n');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS did_sweep_progress/);
    expect(sql).toMatch(/PRIMARY KEY \(vehicle_id, ecu, range_start, range_end\)/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS did_sweep_hits/);
    expect(sql).toMatch(/PRIMARY KEY \(vehicle_id, ecu, did\)/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS did_sweep_chunks/);
    expect(pendingMigrations(4).map((x) => x.version)).toEqual([5]);
    expect(SCHEMA_VERSION).toBe(5);
  });
});
