import { useEffect, useRef, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { CodeNotSupportedError, isUnsupportedResponse, parseRefString, readCode } from '@/services/sensor_reader';
import type { ReadSlot } from '@/lib/explorer_view';

export type ExplorerReadFn = (key: string) => Promise<SensorReadingResponseDTO>;

/** Por defecto: readCode, que pasa por el mutex de transporte (prioridad 'live'). */
const defaultRead: ExplorerReadFn = (key) => {
  const ref = parseRefString(key);
  if (!ref) return Promise.reject(new Error(`ref no canónica: ${key}`));
  return readCode(ref);
};

/**
 * UI paso 4: sondea las claves visibles del Explorador cada `intervalMs`.
 * A diferencia de useLiveReadings, conserva POR QUÉ falló una lectura (no
 * compatible frente a sin respuesta) y el instante de las dos últimas
 * lecturas, de donde salen el estado y la frecuencia. Tick secuencial, que se
 * salta si el anterior sigue en vuelo; `enabled=false` para sin borrar lo leído.
 */
export function useExplorerReadings(
  keys: readonly string[],
  enabled: boolean,
  intervalMs: number = 1000,
  read: ExplorerReadFn = defaultRead,
  now: () => number = Date.now
): Record<string, ReadSlot> {
  const [slots, setSlots] = useState<Record<string, ReadSlot>>({});
  const readRef = useRef(read);
  useEffect(() => {
    readRef.current = read;
  }, [read]);
  const keysKey = keys.join(',');

  useEffect(() => {
    if (!enabled || keysKey === '') return;
    const current = keysKey.split(',');
    let cancelled = false;
    let inFlight = false;
    const tick = async (): Promise<void> => {
      if (inFlight) return;
      inFlight = true;
      try {
        for (const key of current) {
          if (cancelled) return;
          let slot: ReadSlot;
          try {
            const dto = await readRef.current(key);
            slot = { ok: true, dto, at: now() };
          } catch (error) {
            const unsupported = error instanceof CodeNotSupportedError || isUnsupportedResponse(error);
            slot = { ok: false, unsupported, at: now() };
          }
          if (cancelled) return;
          const fresh = slot;
          setSlots((prev) => {
            const before = prev[key];
            const next: ReadSlot = fresh.ok && before?.ok ? { ...fresh, prevAt: before.at } : fresh;
            return { ...prev, [key]: next };
          });
        }
      } finally {
        inFlight = false;
      }
    };
    void tick();
    const id = setInterval(() => void tick(), intervalMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [keysKey, enabled, intervalMs, now]);

  return slots;
}
