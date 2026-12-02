import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { pushTimedReading, type TimedPoint } from '@/lib/sensor_status';

/**
 * UI paso 8 — buffer de ventana fija (`max` lecturas) por ref para las graficas de linea, con la
 * hora de llegada de cada lectura: un corte de conexion deja un hueco en el tiempo y la grafica lo
 * dibuja como hueco (`chart_path.ts:gapThreshold`), no como tramo continuo.
 * Solo se apunta una lectura NUEVA (otra identidad de objeto): si el mapa `readings` se rehace
 * por otra ref, las lecturas que no cambiaron no se duplican. Las demas referencias se conservan,
 * asi las tarjetas memoizadas sin cambios no se vuelven a pintar.
 */
export function useReadingHistory(
  refs: readonly string[],
  readings: Readonly<Record<string, SensorReadingResponseDTO | null | undefined>>,
  max = 60,
  now: () => number = Date.now
): Record<string, TimedPoint[]> {
  const [history, setHistory] = useState<Record<string, TimedPoint[]>>({});
  const seen = useRef(new Map<string, SensorReadingResponseDTO>());
  useEffect(() => {
    const fresh: Array<[string, number]> = [];
    for (const ref of refs) {
      const r = readings[ref];
      if (r && seen.current.get(ref) !== r) {
        seen.current.set(ref, r);
        fresh.push([ref, r.value]);
      }
    }
    if (fresh.length === 0) return;
    const t = now();
    setHistory((prev) => {
      const next: Record<string, TimedPoint[]> = { ...prev };
      for (const [ref, v] of fresh) next[ref] = pushTimedReading(prev[ref] ?? [], v, t, max);
      return next;
    });
  }, [readings, refs, max, now]);
  return history;
}
