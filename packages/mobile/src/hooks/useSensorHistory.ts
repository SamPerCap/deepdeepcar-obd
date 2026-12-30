import { useEffect, useState } from 'react';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import {
  initDatabase,
  insertReading,
  getRecentReadings,
  deleteOlderThan
} from '@/services/storage';
import { cutoffMs, toValues } from '@/lib/reading_retention';
import { logWarn } from '@/lib/logger';

/** Logs a storage failure without ever throwing (keeps the UI alive — CA4). */
function logStorageError(op: string, err: unknown): void {
  logWarn('storage', `${op} failed; degrading to in-memory`, { error: String(err) });
}

/** Return shape of useSensorHistory. */
export interface SensorHistory {
  /** Values loaded from disk on mount (ASC, chronological). [] if none / on error. */
  initialHistory: number[];
  /** True once the initial disk load (+ cleanup) has finished. */
  ready: boolean;
  /** Fire-and-forget persist of one reading; swallows storage errors. */
  persist: (reading: SensorReadingResponseDTO) => void;
}

/**
 * Owns local SQLite persistence for the dashboard (SPEC 0007). On mount it
 * inits the DB, seeds initialHistory from disk (offline support — CA2) and
 * purges readings older than the retention window (CA3). Exposes a resilient
 * persist(). Readings are stored and loaded under `sensorRef`, the ref the detail was opened with (a
 * VAG reading carries its odxId in `did` instead). Any SQLite failure degrades to in-memory only (CA4) — never throws.
 */
export function useSensorHistory(sensorRef: string): SensorHistory {
  const [initialHistory, setInitialHistory] = useState<number[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await initDatabase();
        const recent = await getRecentReadings(sensorRef);
        if (!cancelled) setInitialHistory(toValues(recent));
        await deleteOlderThan(cutoffMs(Date.now()));
      } catch (err) {
        logStorageError('bootstrap', err);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sensorRef]);

  const persist = (reading: SensorReadingResponseDTO): void => {
    insertReading({ ...reading, did: sensorRef }).catch((err) => logStorageError('insertReading', err));
  };

  return { initialHistory, ready, persist };
}
