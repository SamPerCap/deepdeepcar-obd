import { useCallback, useEffect, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { collectHealthSamples, evaluateHealth, type HealthCheckResult } from '@/application/services/health_check_service';
import { withTransport } from '@/services/sensor_reader';
import { baselinePointsFrom, saveBaselinePoints } from '@/services/baseline_repository';
import { currentVoltageProfile } from '@/store/vehicle_profile_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { HEALTH_ABORT_DISCONNECTED, HEALTH_CANCELLED, healthCheckStep, isEngineRunning, type HealthStep } from '@/lib/health_check_flow';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { saveHealthCheckEvent } from '@/services/history_repository';

/** SPEC 0049: 60 muestras a 1 s; cada una toma el mutex por separado. */
export const HEALTH_SAMPLE_COUNT = 60;
export const HEALTH_SAMPLE_INTERVAL_MS = 1000;

const KEEP_AWAKE_TAG = 'health-check';
const CRANK_VIBRATION = [0, 500, 200, 500];

export interface HealthCheckState {
  busy: boolean;
  progress: number | null;
  step: HealthStep | null;
  result: HealthCheckResult | null;
  error: string | null;
  notice: string | null;
  start: () => void;
  cancel: () => void;
}

/**
 * Orquestación del chequeo guiado (SPEC 0049 + U5, sacada de HealthScreen por
 * P1-10): muestreo con un mutex por muestra, evaluación con el perfil de
 * tensión, guardado en informe y línea base, keep-awake mientras mide,
 * vibración en ARRANCA AHORA, cancelación y aborto si se pierde la conexión.
 */
export function useHealthCheck(connected: boolean): HealthCheckState {
  const [progress, setProgress] = useState<number | null>(null);
  const [engineSeen, setEngineSeen] = useState(false);
  const [result, setResult] = useState<HealthCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const unmounted = useRef(false);
  const runId = useRef(0);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    unmounted.current = false;
    const pending = timers.current;
    const run = runId;
    return () => {
      // Desmontaje: corta el bucle de muestreo y los sleeps pendientes (sin fugas, §12).
      unmounted.current = true;
      run.current++;
      pending.forEach(clearTimeout);
      pending.clear();
      deactivateKeepAwake(KEEP_AWAKE_TAG);
    };
  }, []);
  const busy = progress !== null;

  const stopRun = useCallback((message: string) => {
    runId.current++;
    setProgress(null);
    setNotice(message);
    deactivateKeepAwake(KEEP_AWAKE_TAG);
  }, []);

  useEffect(() => {
    if (busy && !connected) stopRun(HEALTH_ABORT_DISCONNECTED);
  }, [busy, connected, stopRun]);

  const start = useCallback(() => {
    const id = ++runId.current;
    const stale = (): boolean => unmounted.current || runId.current !== id;
    setProgress(0);
    setEngineSeen(false);
    setResult(null);
    setError(null);
    setNotice(null);
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined); // si falla, el chequeo sigue
    collectHealthSamples(HEALTH_SAMPLE_COUNT, HEALTH_SAMPLE_INTERVAL_MS, {
      withTransport: (fn) => withTransport((s) => fn(s.connector)),
      sleep: (ms) =>
        new Promise((resolve) => {
          const t = setTimeout(() => {
            timers.current.delete(t);
            resolve();
          }, ms);
          timers.current.add(t);
        }),
      now: Date.now,
      isCancelled: stale,
      onSample: (sample, i) => {
        if (stale()) return;
        if (isEngineRunning(sample.rpm)) setEngineSeen(true);
        setProgress(i + 1);
      }
    })
      .then((samples) => {
        if (stale()) return;
        const evaluated = evaluateHealth(samples, currentVoltageProfile());
        setResult(evaluated);
        useHealthReportStore.getState().set('health', evaluated);
        void saveHealthCheckEvent(evaluated); // UI paso 3: Historial
        void saveBaselinePoints(baselinePointsFrom(evaluated)); // SPEC 0052: un punto por chequeo
        hapticSuccess();
      })
      .catch((e: unknown) => {
        logError('HealthScreen.healthCheck', 'health check failed', errorMeta(e));
        if (!stale()) {
          setError(humanizeError(e));
          hapticError();
        }
      })
      .finally(() => {
        if (stale()) return;
        setProgress(null);
        deactivateKeepAwake(KEEP_AWAKE_TAG);
      });
  }, []);

  const step = progress !== null ? healthCheckStep(progress, HEALTH_SAMPLE_COUNT, engineSeen, HEALTH_SAMPLE_INTERVAL_MS) : null;
  const phase = step?.phase;
  useEffect(() => {
    if (phase === 'crank') Vibration.vibrate(CRANK_VIBRATION);
  }, [phase]);

  const cancel = useCallback(() => stopRun(HEALTH_CANCELLED), [stopRun]);
  return { busy, progress, step, result, error, notice, start, cancel };
}
