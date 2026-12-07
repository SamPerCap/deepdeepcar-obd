/**
 * SPEC 0074 AC2 — migration of the pre-0074 favourites and pins into one «Fijar en En vivo» record,
 * against an in-memory app_meta / pinned_widgets with the shapes the app stored before
 * (legacy `IDE00193` pin, `pins_configured` flag, favourites JSON with engine and `@7E1` keys).
 */
const mockMeta = new Map<string, string>();
let mockPinRows: { did: string; position: number }[] = [];
const mockSql: string[] = [];
let mockFail = false;
let mockFailPins = false;

jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: jest.fn(async (sql: string, params: unknown[] = []) => {
    mockSql.push(sql);
    if (mockFail) throw new Error('sql down');
    const rows = (a: unknown[]) => ({ rows: { _array: a, length: a.length }, rowsAffected: 0 });
    if (/SELECT value FROM app_meta/i.test(sql)) {
      const v = mockMeta.get(String(params[0]));
      return rows(v === undefined ? [] : [{ value: v }]);
    }
    if (/INSERT OR REPLACE INTO app_meta/i.test(sql)) {
      mockMeta.set(String(params[0]), String(params[1]));
      return rows([]);
    }
    if (/SELECT did FROM pinned_widgets/i.test(sql)) {
      if (mockFailPins) throw new Error('pins table unreadable');
      return rows([...mockPinRows].sort((a, b) => a.position - b.position));
    }
    return rows([]);
  })
}));
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: jest.fn(async () => null),
  loadDiscoveryReports: jest.fn(async () => [])
}));
jest.mock('@/services/identified_catalog', () => ({
  loadIdentifiedCatalog: jest.fn(async () => ({ sensors: [], source: 'fallback' }))
}));
jest.mock('@/lib/logger', () => ({ logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn() }));

import { loadLivePins, saveLivePins, LIVE_PINS_KEY } from '@/services/live_pins_repository';
import { defaultPinnedRefs, DEFAULT_PINNED } from '@/lib/sensor_display_catalog';

const FAVORITES = JSON.stringify(['PID:05', 'PID:0C', 'DID:0030@7E1', 'PID:42']);

beforeEach(() => {
  mockMeta.clear();
  mockPinRows = [];
  mockSql.length = 0;
  mockFail = false;
  mockFailPins = false;
});

describe('loadLivePins — migration (SPEC 0074)', () => {
  it('keeps every stored pin and favourite; the legacy data is not deleted', async () => {
    mockPinRows = [
      { did: 'IDE00193', position: 1 },
      { did: 'PID:0C', position: 0 }
    ];
    mockMeta.set('pins_configured', '1');
    mockMeta.set('explorer_favorites', FAVORITES);

    const pins = await loadLivePins();

    expect(pins).toMatchObject({ large: ['PID:0C', 'DID:0093'], persisted: true });
    expect(pins.small).toEqual(['PID:05', 'DID:0030@7E1', 'PID:42']);
    expect(JSON.parse(mockMeta.get(LIVE_PINS_KEY) ?? '')).toEqual({ v: 1, large: ['PID:0C', 'IDE00193'], small: ['PID:05', 'DID:0030@7E1', 'PID:42'] });
    expect(mockMeta.get('explorer_favorites')).toBe(FAVORITES);
    expect(mockPinRows).toHaveLength(2);
    expect(mockSql.some((s) => /DELETE/i.test(s))).toBe(false);
  });

  it('a second load reads the record and does not migrate again', async () => {
    mockMeta.set('pins_configured', '1');
    mockMeta.set('explorer_favorites', FAVORITES);
    await loadLivePins();
    mockMeta.set('explorer_favorites', JSON.stringify(['PID:0D']));
    mockSql.length = 0;
    const again = await loadLivePins();
    expect(again.small).toEqual(['PID:05', 'PID:0C', 'DID:0030@7E1', 'PID:42']);
    expect(mockSql.some((s) => /pinned_widgets/i.test(s))).toBe(false);
  });

  it('never-configured pins → vehicle defaults, favourites that are defaults stay out of small', async () => {
    mockMeta.set('explorer_favorites', FAVORITES);
    const pins = await loadLivePins();
    const defaults = defaultPinnedRefs([]);
    expect(pins.large).toEqual(defaults);
    expect(pins.small).toEqual(['PID:05', 'PID:0C', 'DID:0030@7E1', 'PID:42'].filter((r) => !defaults.includes(r)));
    expect(JSON.parse(mockMeta.get(LIVE_PINS_KEY) ?? '').large).toBeNull();
  });

  it('pins configured empty (user unpinned all) stay empty', async () => {
    mockMeta.set('pins_configured', '1');
    expect((await loadLivePins()).large).toEqual([]);
  });

  it('a malformed record is migrated again from the legacy data', async () => {
    mockMeta.set(LIVE_PINS_KEY, '{"v":1,"large":"oops"}');
    mockMeta.set('explorer_favorites', FAVORITES);
    expect((await loadLivePins()).small).toContain('DID:0030@7E1');
  });

  it('unreadable legacy pins: no partial migration is saved, changes stay in memory', async () => {
    mockFailPins = true;
    mockMeta.set('explorer_favorites', FAVORITES);
    await expect(loadLivePins()).resolves.toMatchObject({ persisted: false });
    expect(mockMeta.has(LIVE_PINS_KEY)).toBe(false);
  });

  it('SQL failure → defaults, never throws', async () => {
    mockFail = true;
    await expect(loadLivePins()).resolves.toEqual({ large: [...DEFAULT_PINNED], small: [], persisted: false });
  });
});

describe('saveLivePins', () => {
  it('writes the record; a failure is swallowed', async () => {
    await saveLivePins({ large: ['PID:0C'], small: ['PID:42'] });
    expect(JSON.parse(mockMeta.get(LIVE_PINS_KEY) ?? '')).toEqual({ v: 1, large: ['PID:0C'], small: ['PID:42'] });
    mockFail = true;
    await expect(saveLivePins({ large: [], small: [] })).resolves.toBeUndefined();
  });
});
