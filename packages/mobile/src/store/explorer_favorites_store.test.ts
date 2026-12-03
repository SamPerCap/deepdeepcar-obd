/** SPEC 0058: shared favourites store and its persistence of multi-ECU keys. */
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import { loadExplorerFavorites, saveExplorerFavorites } from '@/services/explorer_favorites_repository';
import { useExplorerFavorites } from '@/store/explorer_favorites_store';

function storedRows(value: string | null): { rows: { _array: Array<{ value: string }> } } {
  return { rows: { _array: value === null ? [] : [{ value }] } };
}

describe('explorer_favorites_repository', () => {
  beforeEach(() => mockExec.mockReset());

  it('keeps engine and multi-ECU keys and drops malformed ones', async () => {
    mockExec.mockResolvedValue(storedRows(JSON.stringify(['PID:0C', 'DID:0030@7E1', 'DID:0030@zz', 'garbage', 7])));
    await expect(loadExplorerFavorites()).resolves.toEqual(['PID:0C', 'DID:0030@7E1']);
  });

  it('saves the list as JSON', async () => {
    mockExec.mockResolvedValue(storedRows(null));
    await saveExplorerFavorites(['DID:0030@7E1']);
    expect(mockExec).toHaveBeenCalledWith(expect.stringContaining('INSERT OR REPLACE'), ['explorer_favorites', '["DID:0030@7E1"]']);
  });
});

describe('useExplorerFavorites', () => {
  beforeEach(() => {
    mockExec.mockReset();
    useExplorerFavorites.setState({ favorites: [], hydrated: false });
  });

  it('a toggle before hydration waits for the stored list instead of overwriting it', async () => {
    mockExec.mockImplementation(async (sql: string) => (sql.startsWith('SELECT') ? storedRows('["PID:05"]') : storedRows(null)));
    useExplorerFavorites.getState().toggle('PID:0C');
    await useExplorerFavorites.getState().hydrate();
    await new Promise((r) => setImmediate(r));
    expect(useExplorerFavorites.getState().favorites).toEqual(['PID:05', 'PID:0C']);
    const saves = mockExec.mock.calls.filter(([sql]) => String(sql).startsWith('INSERT'));
    expect(saves.at(-1)?.[1]).toEqual(['explorer_favorites', '["PID:05","PID:0C"]']);
  });

  it('concurrent hydrations load once', async () => {
    mockExec.mockResolvedValue(storedRows('[]'));
    await Promise.all([useExplorerFavorites.getState().hydrate(), useExplorerFavorites.getState().hydrate()]);
    expect(mockExec.mock.calls.filter(([sql]) => String(sql).startsWith('SELECT'))).toHaveLength(1);
  });
});
