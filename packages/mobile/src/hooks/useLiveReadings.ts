import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodeByRef } from '@/services/sensor_reader';

export interface LiveReadingsState {
  [ref: string]: SensorReadingResponseDTO | null;
}

/** Mapa inicial/no-data: cada ref → null. */
function nullMap(refs: readonly string[]): LiveReadingsState {
  const map: LiveReadingsState = {};
  for (const ref of refs) {
    map[ref] = null;
  }
  return map;
}

/**
 * Sondea read(ref) para cada ref de `refs` cada `intervalMs` (default 1000).
 * `refs` admite refs canónicas ('PID:0C', 'DID:0093') y DIDs legados
 * ('IDE00193'): readCodeByRef despacha (RF5, SPEC 0033). El estado se clava
 * por el string de entrada. El tick es SECUENCIAL (el transporte ELM327 es
 * estrictamente request/response — contrato 0033 §2) y se SALTA si el
 * anterior sigue en vuelo (la cola no crece con lecturas lentas). Fallo o
 * falta de sesión → null (no-data). Limpia el intervalo al desmontar.
 * `read` inyectable para tests. `enabled=false` detiene el sondeo sin borrar
 * las últimas lecturas (R3: pantalla sin foco o app en segundo plano).
 */
export function useLiveReadings(
  refs: readonly string[],
  intervalMs: number = 1000,
  read: (ref: string) => Promise<SensorReadingResponseDTO> = readCodeByRef,
  enabled: boolean = true
): LiveReadingsState {
  const refsKey = refs.join(',');
  const [readings, setReadings] = useState<LiveReadingsState>(() => nullMap(refs));
  const readRef = useRef(read);

  useEffect(() => {
    readRef.current = read;
  }, [read]);

  const lastKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const current = refsKey ? refsKey.split(',') : [];
    if (lastKeyRef.current !== refsKey) {
      lastKeyRef.current = refsKey;
      setReadings(nullMap(current));
    }
    if (!enabled) {
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const tick = async (): Promise<void> => {
      if (inFlight) {
        return;
      }
      inFlight = true;
      try {
        for (const ref of current) {
          if (cancelled) {
            return;
          }
          try {
            const r = await readRef.current(ref);
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: r }));
            }
          } catch {
            if (!cancelled) {
              setReadings((prev) => ({ ...prev, [ref]: null }));
            }
          }
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const id = setInterval(() => {
      void tick();
    }, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [refsKey, intervalMs, enabled]);

  return readings;
}
