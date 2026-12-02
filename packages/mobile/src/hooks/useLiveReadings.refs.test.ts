/**
 * SPEC 0033 (§6.3) — useLiveReadings.ts: sondeo de refs mixtas (PID
 * canónico + DID legado), fallo por ref mapea a null (CA3), tick
 * SECUENCIAL (transporte ELM327 request/response, §2), guard `inFlight`
 * que salta ticks nuevos mientras uno sigue en vuelo, y default
 * `readCodeByRef` (RF5) cuando no se inyecta `read`.
 *
 * `sensor_reader.test.ts`/`useLiveReadings.test.ts` existentes NO se tocan
 * (siempre inyectan `read`, contrato §7).
 */
import { renderHook, act } from '@testing-library/react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

const mockReadCodeByRef = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (ref: string) => mockReadCodeByRef(ref)
}));

import { useLiveReadings } from './useLiveReadings';

const base: Omit<SensorReadingResponseDTO, 'did'> = {
  value: 1,
  unit: 'x',
  withinRange: true,
  range: [0, 1]
};

describe('useLiveReadings — refs mixtas y concurrencia (SPEC 0033)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockReadCodeByRef.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sondea refs mixtas (PID canónico + DID legado) y clava el estado por el string de entrada', async () => {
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

  it('CA3: el fallo de una ref mapea a null sin tumbar las demás', async () => {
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

  it('las lecturas de un tick son secuenciales (no solapadas)', async () => {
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

  it('si un tick sigue en vuelo, los siguientes se saltan (guard inFlight)', async () => {
    const read = jest.fn(() => new Promise<never>(() => {}));

    renderHook(() => useLiveReadings(['A', 'B'], 1000, read));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3500);
    });

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('sin read inyectado usa readCodeByRef como default (RF5)', async () => {
    mockReadCodeByRef.mockResolvedValue({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] });

    renderHook(() => useLiveReadings(['PID:0C']));

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(mockReadCodeByRef).toHaveBeenCalledWith('PID:0C');
  });
});
