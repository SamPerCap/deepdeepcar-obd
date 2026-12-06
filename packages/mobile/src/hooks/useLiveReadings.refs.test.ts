/**
 * SPEC 0033 (§6.3) — useLiveReadings.ts: polling of mixed refs (canonical
 * PID + legacy DID), per-ref failure maps to null (CA3), SEQUENTIAL
 * tick (ELM327 request/response transport, §2), `inFlight` guard
 * that skips new ticks while one is still in flight, and default
 * `readCodeByRef` (RF5) when `read` is not injected.
 *
 * The existing `sensor_reader.test.ts`/`useLiveReadings.test.ts` are NOT touched
 * (they always inject `read`, contract §7).
 */
import { renderHook, act } from '@testing-library/react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const mockReadCodeByRef = jest.fn();
const mockReadCodesByRef = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (ref: string) => mockReadCodeByRef(ref),
  readCodesByRef: (refs: readonly string[]) => mockReadCodesByRef(refs)
}));

import { useLiveReadings } from './useLiveReadings';

const base: Omit<SensorReadingResponseDTO, 'did'> = {
  value: 1,
  unit: 'x',
  withinRange: true,
  range: [0, 1]
};

describe('useLiveReadings — mixed refs and concurrency (SPEC 0033)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReadCodeByRef.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('polls mixed refs (canonical PID + legacy DID) and keys the state by the input string', async () => {
    const read = jest.fn((ref: string) => Promise.resolve({ ...base, did: ref }));

    const { result } = renderHook(() => useLiveReadings(['PID:0C', 'IDE00193'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(result.current['PID:0C']).not.toBeNull();
    expect(result.current.IDE00193).not.toBeNull();
    expect(read).toHaveBeenCalledWith('PID:0C');
    expect(read).toHaveBeenCalledWith('IDE00193');
  });

  it('CA3: one ref failing maps to null without taking down the others', async () => {
    const read = jest.fn((ref: string) =>
      ref === 'PID:0C' ? Promise.reject(new Error('ProtocolError')) : Promise.resolve({ ...base, did: ref })
    );

    const { result } = renderHook(() => useLiveReadings(['PID:0C', 'IDE00193'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(result.current['PID:0C']).toBeNull();
    expect(result.current.IDE00193).toEqual({ ...base, did: 'IDE00193' });
  });

  it('the reads of a tick are sequential (not overlapped)', async () => {
    const order: string[] = [];
    const read = jest.fn(async (ref: string) => {
      order.push(`start:${ref}`);
      await Promise.resolve();
      order.push(`end:${ref}`);
      return { ...base, did: ref };
    });

    renderHook(() => useLiveReadings(['A', 'B'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(order).toEqual(['start:A', 'end:A', 'start:B', 'end:B']);
  });

  it('if a tick is still in flight, the following ones are skipped (inFlight guard)', async () => {
    const read = jest.fn(() => new Promise<never>(() => {}));

    renderHook(() => useLiveReadings(['A', 'B'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3500);
    });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('without an injected read, reads each cycle as ONE batch with readCodesByRef (SPEC 0070 RF5)', async () => {
    const rpm = { did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] };
    mockReadCodesByRef.mockReset();
    mockReadCodesByRef.mockResolvedValue({ items: [{ ref: 'PID:0C', value: rpm }, { ref: 'PID:0D', error: new Error('NO DATA') }], requests: 1 });

    const { result } = renderHook(() => useLiveReadings(['PID:0C', 'PID:0D']));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(mockReadCodesByRef).toHaveBeenCalledWith(['PID:0C', 'PID:0D']);
    expect(mockReadCodeByRef).not.toHaveBeenCalled();
    expect(result.current).toEqual({ 'PID:0C': rpm, 'PID:0D': null });
  });
});
