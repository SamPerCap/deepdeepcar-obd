/** Sensor detail history: each sensor sees only its own stored readings. */
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const mockRows: Array<{ id: number; did: string; value: number; unit: string; timestamp: number }> = [];
jest.mock('@/lib/logger', () => ({ logWarn: jest.fn() }));
jest.mock('@/services/storage', () => ({
  initDatabase: jest.fn(async () => undefined),
  deleteOlderThan: jest.fn(async () => 0),
  insertReading: jest.fn(async (r: { did: string; value: number; unit: string }) => {
    mockRows.push({ id: mockRows.length, did: r.did, value: r.value, unit: r.unit, timestamp: mockRows.length });
  }),
  getRecentReadings: jest.fn(async (did: string) => mockRows.filter((r) => r.did === did))
}));

import { useSensorHistory } from './useSensorHistory';

const dto = (did: string, value: number): SensorReadingResponseDTO => ({ did, value, unit: '', withinRange: true, range: [0, 1] });

beforeEach(() => {
  mockRows.length = 0;
});

async function historyOf(ref: string): Promise<number[]> {
  const { result, unmount } = renderHook(() => useSensorHistory(ref));
  await waitFor(() => expect(result.current.ready).toBe(true));
  unmount();
  return result.current.initialHistory;
}

it('does not mix the readings of another sensor', async () => {
  const { result } = renderHook(() => useSensorHistory('PID:0C'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  act(() => result.current.persist(dto('PID:0C', 2500)));
  expect(await historyOf('PID:05')).toEqual([]);
  expect(await historyOf('PID:0C')).toEqual([2500]);
});

it('a VAG sensor is stored under the ref it is opened with, not the alias its reading carries', async () => {
  const { result } = renderHook(() => useSensorHistory('DID:0093'));
  await waitFor(() => expect(result.current.ready).toBe(true));
  act(() => result.current.persist(dto('IDE00193', 12)));
  expect(await historyOf('DID:0093')).toEqual([12]);
});
