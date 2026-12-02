/** SPEC 0052 — baseline repository (mocked SQL, log_repository.test pattern). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import { baselinePointsFrom, loadBaselineSeries, resetBaseline, saveBaselinePoints, MAX_POINTS_PER_METRIC } from './baseline_repository';

beforeEach(() => mockExec.mockReset());

describe('baseline_repository', () => {
  it('baselinePointsFrom: only measured, non-grey', () => {
    expect(
      baselinePointsFrom({
        verdict: 'green',
        sampleCount: 60,
        checks: [
          { id: 'batteryRest', label: '', traffic: 'green', message: '', measured: 12.6 },
          { id: 'charging', label: '', traffic: 'grey', message: '', measured: null },
          { id: 'thermostat', label: '', traffic: 'grey', message: '', measured: 60 },
          { id: 'fuelTrim', label: '', traffic: 'amber', message: '', measured: 12 }
        ]
      })
    ).toEqual({ restVoltage: 12.6, fuelTrim: 12 });
  });

  it('save: INSERT + purge per metric with the cap', async () => {
    mockExec.mockResolvedValue({ rows: { _array: [] } });
    await saveBaselinePoints({ restVoltage: 12.6 }, 1000);
    expect(mockExec.mock.calls[0][1]).toEqual([1000, 'restVoltage', 12.6]);
    expect(mockExec.mock.calls[1][0]).toMatch(/DELETE FROM health_baselines/);
    expect(mockExec.mock.calls[1][1]).toEqual(['restVoltage', 'restVoltage', MAX_POINTS_PER_METRIC]);
  });

  it('load groups in order and is resilient to failures', async () => {
    mockExec.mockResolvedValueOnce({ rows: { _array: [{ metric: 'fuelTrim', value: 1 }, { metric: 'fuelTrim', value: 2 }, { metric: 'restVoltage', value: 12.5 }] } });
    await expect(loadBaselineSeries()).resolves.toEqual({ fuelTrim: [1, 2], restVoltage: [12.5] });
    mockExec.mockRejectedValueOnce(new Error('sql'));
    await expect(loadBaselineSeries()).resolves.toEqual({});
  });

  it('resetBaseline deletes everything or one metric and does not throw on failure (P1-7)', async () => {
    mockExec.mockResolvedValue({ rows: { _array: [] } });
    await expect(resetBaseline()).resolves.toBe(true);
    expect(mockExec.mock.calls[0]).toEqual(['DELETE FROM health_baselines']);
    await resetBaseline('restVoltage');
    expect(mockExec.mock.calls[1]).toEqual(['DELETE FROM health_baselines WHERE metric = ?', ['restVoltage']]);
    mockExec.mockRejectedValueOnce(new Error('sql'));
    await expect(resetBaseline()).resolves.toBe(false);
  });
});
