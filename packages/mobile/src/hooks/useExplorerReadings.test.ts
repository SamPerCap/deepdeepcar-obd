import { renderHook, act } from '@testing-library/react-native';
import { useExplorerReadings } from '@/hooks/useExplorerReadings';
import { CodeNotSupportedError } from '@/services/sensor_reader';

const dto = { did: 'PID:0C', value: 800, unit: 'rpm', withinRange: true, range: [0, 16000] as [number, number] };

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

describe('useExplorerReadings', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('guarda la lectura con prevAt y distingue no compatible de sin respuesta', async () => {
    let t = 1000;
    const now = (): number => t;
    const read = jest.fn(async (key: string) => {
      if (key === 'PID:5E') throw new CodeNotSupportedError(key);
      if (key === 'PID:0D') throw new Error('timeout');
      return dto;
    });
    const keys = ['PID:0C', 'PID:5E', 'PID:0D'];
    const { result } = renderHook(() => useExplorerReadings(keys, true, 1000, read, now));
    await act(flush);
    expect(result.current['PID:0C']).toEqual({ ok: true, dto, at: 1000 });
    expect(result.current['PID:5E']).toEqual({ ok: false, unsupported: true, at: 1000 });
    expect(result.current['PID:0D']).toEqual({ ok: false, unsupported: false, at: 1000 });
    t = 2200;
    await act(async () => {
      jest.advanceTimersByTime(1000);
      await flush();
    });
    expect(result.current['PID:0C']).toEqual({ ok: true, dto, at: 2200, prevAt: 1000 });
  });

  it('no lee nada si está desactivado', () => {
    const read = jest.fn(async () => dto);
    renderHook(() => useExplorerReadings(['PID:0C'], false, 1000, read));
    jest.advanceTimersByTime(3000);
    expect(read).not.toHaveBeenCalled();
  });
});
