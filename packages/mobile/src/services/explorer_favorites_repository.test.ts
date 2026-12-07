/** SPEC 0058: legacy favourites (read once by the SPEC 0074 live pins migration), multi-ECU keys. */
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import { loadExplorerFavorites } from '@/services/explorer_favorites_repository';

function storedRows(value: string | null): { rows: { _array: Array<{ value: string }> } } {
  return { rows: { _array: value === null ? [] : [{ value }] } };
}

describe('explorer_favorites_repository', () => {
  beforeEach(() => mockExec.mockReset());

  it('keeps engine and multi-ECU keys and drops malformed ones', async () => {
    mockExec.mockResolvedValue(storedRows(JSON.stringify(['PID:0C', 'DID:0030@7E1', 'DID:0030@zz', 'garbage', 7])));
    await expect(loadExplorerFavorites()).resolves.toEqual(['PID:0C', 'DID:0030@7E1']);
  });
});
