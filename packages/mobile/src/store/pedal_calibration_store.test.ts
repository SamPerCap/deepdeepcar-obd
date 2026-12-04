/** SPEC 0059 RF3: pedal calibration persistence (app_meta) and its shared store. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import { loadPedalCalibrations, pedalCalibrationKey, savePedalCalibrations } from '@/services/pedal_calibration_repository';
import { usePedalCalibration } from '@/store/pedal_calibration_store';

function storedRows(value: string | null): { rows: { _array: Array<{ value: string }> } } {
  return { rows: { _array: value === null ? [] : [{ value }] } };
}

describe('pedal_calibration_repository', () => {
  beforeEach(() => mockExec.mockReset());

  it('stores one JSON per vehicle under pedal_calibration:<vehicleId>', async () => {
    mockExec.mockResolvedValue(storedRows(null));
    await savePedalCalibrations('car-1', { 'PID:49': { minSeen: 14.1, maxSeen: 72.9 } });
    expect(mockExec).toHaveBeenCalledWith(expect.stringContaining('INSERT OR REPLACE'), [
      'pedal_calibration:car-1',
      '{"PID:49":{"minSeen":14.1,"maxSeen":72.9}}'
    ]);
    expect(pedalCalibrationKey('car-1')).toBe('pedal_calibration:car-1');
  });

  it('loads valid entries and drops malformed ones', async () => {
    mockExec.mockResolvedValue(
      storedRows(JSON.stringify({ 'PID:49': { minSeen: 14, maxSeen: 73 }, 'PID:4A': { minSeen: 90, maxSeen: 10 }, 'PID:11': { minSeen: 1, maxSeen: 2 } }))
    );
    await expect(loadPedalCalibrations('car-1')).resolves.toEqual({ 'PID:49': { minSeen: 14, maxSeen: 73 } });
  });

  it('never throws: corrupt JSON or a DB error give {}', async () => {
    mockExec.mockResolvedValueOnce(storedRows('{not json'));
    await expect(loadPedalCalibrations('car-1')).resolves.toEqual({});
    mockExec.mockRejectedValueOnce(new Error('db'));
    await expect(loadPedalCalibrations('car-1')).resolves.toEqual({});
  });
});

describe('usePedalCalibration', () => {
  beforeEach(() => {
    mockExec.mockReset();
    usePedalCalibration.setState({ vehicleId: '', calibrations: {}, hydrated: false });
  });

  it('readings before hydration are merged with the stored extremes, not overwrite them', async () => {
    mockExec.mockResolvedValue(storedRows(JSON.stringify({ 'PID:49': { minSeen: 14, maxSeen: 73 } })));
    usePedalCalibration.getState().observe('PID:49', 30);
    expect(mockExec).not.toHaveBeenCalled(); // nothing saved before the load
    await usePedalCalibration.getState().hydrate('car-1');
    expect(usePedalCalibration.getState().calibrations['PID:49']).toEqual({ minSeen: 14, maxSeen: 73 });
  });

  it('after hydration, only a widening reading is persisted', async () => {
    mockExec.mockResolvedValue(storedRows(JSON.stringify({ 'PID:49': { minSeen: 14, maxSeen: 73 } })));
    await usePedalCalibration.getState().hydrate('car-1');
    mockExec.mockClear();
    usePedalCalibration.getState().observe('PID:49', 40);
    expect(mockExec).not.toHaveBeenCalled();
    usePedalCalibration.getState().observe('PID:49', 12);
    await Promise.resolve();
    await Promise.resolve();
    expect(mockExec).toHaveBeenCalledWith(expect.stringContaining('INSERT OR REPLACE'), [
      'pedal_calibration:car-1',
      JSON.stringify({ 'PID:49': { minSeen: 12, maxSeen: 73 } })
    ]);
  });
});
