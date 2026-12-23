/**
 * SPEC 0026 (§7.4) — useLiveReadings.ts: polls an injectable `read` fn
 * (defaults to sensor_reader.readSensor) for each DID every `intervalMs`,
 * keyed by DID. Headless-testable subset per contract: no active session
 * (read() rejects) -> nulls, and the interval is cleared on unmount (no
 * leaks — CA9 groundwork). The live-updating-values behaviour itself is
 * CA12 (manual, hardware).
 */
import { renderHook, act } from '@testing-library/react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { useLiveReadings } from './useLiveReadings';

const baseReading: SensorReadingResponseDTO = {
  did: 'IDE00193',
  value: 12,
  unit: 'bar',
  withinRange: true,
  range: [5, 16]
};

describe('useLiveReadings (SPEC 0026 §7.4)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns null for every DID while the injected read() rejects (no active session)', async () => {
    const read = jest.fn().mockRejectedValue(new Error('No hay sesión de conexión activa.'));

    const { result } = renderHook(() => useLiveReadings(['IDE00193', 'IDE00201'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(result.current.IDE00193).toBeNull();
    expect(result.current.IDE00201).toBeNull();
  });

  it('polls read() for each DID on every tick and stores the resolved reading', async () => {
    const read = jest.fn().mockResolvedValue(baseReading);

    const { result } = renderHook(() => useLiveReadings(['IDE00193'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(read).toHaveBeenCalledWith('IDE00193');
    expect(result.current.IDE00193).toEqual(baseReading);
  });

  it('clears the polling interval on unmount (no leaks)', () => {
    const read = jest.fn().mockResolvedValue(baseReading);
    const clearIntervalSpy = jest.spyOn(global, 'clearInterval');

    const { unmount } = renderHook(() => useLiveReadings(['IDE00193'], 1000, read));
    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
    clearIntervalSpy.mockRestore();
  });

  it('does not keep polling after unmount', async () => {
    const read = jest.fn().mockResolvedValue(baseReading);
    const { unmount } = renderHook(() => useLiveReadings(['IDE00193'], 1000, read));

    unmount();
    read.mockClear();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });

    expect(read).not.toHaveBeenCalled();
  });

  it('does not poll while disabled and resumes when re-enabled (R3)', async () => {
    const read = jest.fn().mockResolvedValue(baseReading);
    const { result, rerender } = renderHook(({ on }) => useLiveReadings(['IDE00193'], 1000, read, on), {
      initialProps: { on: true }
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.IDE00193).toEqual(baseReading);
    read.mockClear();

    rerender({ on: false });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(read).not.toHaveBeenCalled();
    expect(result.current.IDE00193).toEqual(baseReading); // keeps the last value

    rerender({ on: true });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('SPEC 0084: coolant is read at most every 5 s and keeps its last reading in between', async () => {
    const read = jest.fn().mockResolvedValue(baseReading);
    const { result } = renderHook(() => useLiveReadings(['PID:05', 'PID:0C'], 1000, read));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    const calls = (ref: string): number => read.mock.calls.filter(([r]) => r === ref).length;
    expect(calls('PID:0C')).toBe(6);
    expect(calls('PID:05')).toBe(2); // t = 0, 5 s
    expect(result.current['PID:05']).toEqual(baseReading);
  });

  it('SPEC 0062 RF5: a gateway-unit code is read at most every 2 s; engine codes every tick', async () => {
    const read = jest.fn().mockResolvedValue(baseReading);
    const { result } = renderHook(() => useLiveReadings(['DID:2203@714', 'PID:0C'], 1000, read));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4000);
    });
    const calls = (ref: string): number => read.mock.calls.filter(([r]) => r === ref).length;
    expect(calls('PID:0C')).toBe(5); // t = 0, 1, 2, 3, 4 s
    expect(calls('DID:2203@714')).toBe(3); // t = 0, 2, 4 s
    expect(result.current['DID:2203@714']).toEqual(baseReading); // a skipped tick keeps the last reading
  });
});
