/** SPEC 0061 RF5 — per-(vehicle, unit) identification persistence (mocked SQL, baseline_repository pattern). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import { saveUnitIdentification, loadUnitIdentifications, pruneUnitIdentifications } from './unit_identification_repository';

beforeEach(() => mockExec.mockReset());

describe('unit_identification_repository', () => {
  it('save upserts one row per (vehicle, unit) with the fields as JSON', async () => {
    mockExec.mockResolvedValue({ rows: { _array: [] } });
    await saveUnitIdentification('v1', { ecuAddress: '714', readAt: 5, partNumber: 'ZZZ920SIM01', systemName: 'KOMB' });
    const [sql, params] = mockExec.mock.calls[0];
    expect(sql).toMatch(/INSERT OR REPLACE INTO unit_identifications/);
    expect(params.slice(0, 3)).toEqual(['v1', '714', 5]);
    expect(JSON.parse(params[3] as string)).toEqual({ partNumber: 'ZZZ920SIM01', systemName: 'KOMB' });
  });

  it('prune deletes the cards of units not found (all of them when none was found)', async () => {
    mockExec.mockResolvedValue({ rows: { _array: [] } });
    await pruneUnitIdentifications('v1', ['7E0', '714']);
    expect(mockExec.mock.calls[0][0]).toMatch(/DELETE FROM unit_identifications WHERE vehicle_id = \? AND ecu_address NOT IN \(\?, \?\)/);
    expect(mockExec.mock.calls[0][1]).toEqual(['v1', '7E0', '714']);
    await pruneUnitIdentifications('v1', []);
    expect(mockExec.mock.calls[1][0]).toMatch(/WHERE vehicle_id = \?$/);
    expect(mockExec.mock.calls[1][1]).toEqual(['v1']);
  });

  it('load rebuilds the cards, drops unknown or malformed fields, and is resilient', async () => {
    mockExec.mockResolvedValueOnce({
      rows: {
        _array: [
          { ecu_address: '714', read_at: 5, fields_json: '{"partNumber":"A","evil":"x","cvns":["01"],"systemName":3}' },
          { ecu_address: '710', read_at: 6, fields_json: 'not json' }
        ]
      }
    });
    await expect(loadUnitIdentifications('v1')).resolves.toEqual([
      { ecuAddress: '714', readAt: 5, partNumber: 'A', cvns: ['01'] },
      { ecuAddress: '710', readAt: 6 }
    ]);
    mockExec.mockRejectedValueOnce(new Error('sql'));
    await expect(loadUnitIdentifications('v1')).resolves.toEqual([]);
  });
});
