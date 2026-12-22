jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

/** app_meta as a map: what survives an app restart. */
const mockMeta = new Map<string, string>();
let mockBroken = false;
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: jest.fn(async (sql: string, params: string[]) => {
    if (mockBroken) throw new Error('db closed');
    if (sql.startsWith('SELECT')) return { rows: { _array: mockMeta.has(params[0]) ? [{ value: mockMeta.get(params[0]) }] : [] } };
    mockMeta.set(params[0], params[1]);
    return { rows: { _array: [] } };
  })
}));

import type { TripChunk, TripMeta, TripSignal } from '@/lib/trip_format';
import { addToStudyRecord, loadStudyRecord, recordFromTrip } from './study_repository';
import { createMemoryTripStore, type TripStore } from './trip_repository';

const signal = (ref: string, decode: unknown = null): TripSignal => ({ ref, name: null, unit: null, decode, valid: null, display: null, tier: 'slow', bytes: 2 });
const TIERS = { fast: 500, medium: 7500, slow: 60000 };
const meta = (signals: TripSignal[]): TripMeta => ({ startedAt: 1, endedAt: 2, endReason: 'user', appVersion: '0', signals, scheduler: { targetsMs: TIERS, periodsMs: TIERS, rps: null } });
const chunk = (...s: TripChunk['s']): TripChunk => ({ s, e: [] });

async function storeWithTrips(): Promise<TripStore> {
  const store = createMemoryTripStore();
  const m = meta([signal('PID:0C', {}), signal('DID:1200'), signal('DID:1201')]);
  const a = await store.createTrip(m);
  await store.appendChunk(a, 0, chunk([0, 1, 5], [1, 2, 7], [2, 3, 9]), m);
  await store.appendChunk(a, 1, chunk([1, 9, 8]), m);
  const b = await store.createTrip(m);
  await store.appendChunk(b, 0, chunk([2, 1, 9]), m);
  return store;
}

beforeEach(() => {
  mockMeta.clear();
  mockBroken = false;
});

describe('study_repository (SPEC 0083 AC6)', () => {
  it('counts reads and changes across chunks, only of uncatalogued signals', () => {
    const m = meta([signal('PID:0C', {}), signal('DID:1200')]);
    expect(recordFromTrip({ meta: m, chunks: [chunk([0, 1, 1], [1, 1, 4]), chunk([1, 2, 4], [1, 3, 5], [7, 3, 5])] })).toEqual({ 'DID:1200': { n: 3, changed: true } });
  });

  it('is seeded once from the stored trips and survives a restart', async () => {
    const seeded = { 'DID:1200': { n: 2, changed: true }, 'DID:1201': { n: 2, changed: false } };
    expect(await loadStudyRecord(await storeWithTrips())).toEqual(seeded);
    const never = { listTrips: jest.fn() } as unknown as TripStore;
    expect(await loadStudyRecord(never)).toEqual(seeded);
    expect(never.listTrips).not.toHaveBeenCalled();
  });

  it('adds what a trip learnt', async () => {
    await loadStudyRecord(await storeWithTrips());
    await addToStudyRecord({ 'DID:1201': { n: 40, changed: true } });
    expect((await loadStudyRecord())['DID:1201']).toEqual({ n: 42, changed: true });
  });

  it('a trip that cannot be read is left out of the seed', async () => {
    const store = await storeWithTrips();
    const [last] = await store.listTrips();
    const load = store.loadTrip;
    const flaky = { ...store, loadTrip: async (id: number) => (id === last.id ? Promise.reject(new Error('bad json')) : load(id)) };
    expect(Object.keys(await loadStudyRecord(flaky)).length).toBeGreaterThan(0);
  });

  it('a corrupt value is an empty record, and a broken database never throws', async () => {
    mockMeta.set('study_codes', '{oops');
    expect(await loadStudyRecord()).toEqual({});
    mockBroken = true;
    expect(await loadStudyRecord()).toEqual({});
    await expect(addToStudyRecord({ 'DID:1200': { n: 1, changed: false } })).resolves.toBeUndefined();
  });
});
