import { renderHook } from '@testing-library/react-native';
import { useReadingHistory } from './useReadingHistory';

const reading = (value: number) => ({ value, unit: 'V' }) as never;

describe('useReadingHistory', () => {
  it('acumula por ref con ventana fija, con la hora de cada lectura, y no toca refs sin lectura', () => {
    const refs = ['A', 'B'];
    let t = 1000;
    const now = () => t;
    const { result, rerender } = renderHook(({ r }) => useReadingHistory(refs, r, 3, now), {
      initialProps: { r: { A: reading(1) } as Record<string, never> }
    });
    for (const v of [2, 3, 4]) {
      t += 500;
      rerender({ r: { A: reading(v) } as Record<string, never> });
    }
    expect(result.current.A).toEqual([
      { tMs: 1500, value: 2 },
      { tMs: 2000, value: 3 },
      { tMs: 2500, value: 4 }
    ]);
    expect(result.current.B).toBeUndefined();
  });

  it('un corte (lecturas que no llegan) queda como salto de tiempo, y la misma lectura no se duplica', () => {
    const refs = ['A', 'B'];
    let t = 0;
    const now = () => t;
    const a1 = reading(90);
    const { result, rerender } = renderHook(({ r }) => useReadingHistory(refs, r, 10, now), {
      initialProps: { r: { A: a1 } as Record<string, never> }
    });
    t = 500;
    rerender({ r: { A: a1, B: reading(1) } as Record<string, never> }); // solo cambia B
    expect(result.current.A).toEqual([{ tMs: 0, value: 90 }]);
    t = 60_000; // 60 s sin lecturas
    rerender({ r: { A: reading(60), B: reading(1) } as Record<string, never> });
    expect(result.current.A?.map((p) => p.tMs)).toEqual([0, 60_000]);
  });
});
