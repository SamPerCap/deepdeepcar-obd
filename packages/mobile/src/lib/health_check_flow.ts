/**
 * Audit U5 — guided health check. Pure logic: from how many
 * samples have been taken and whether the engine has already been seen running, which step to show.
 * ignition (resting battery) -> ARRANCA AHORA -> idle -> end.
 */
export const IGNITION_SAMPLES = 10;
export const ENGINE_RUNNING_RPM = 300;

export type HealthPhase = 'ignition' | 'crank' | 'idle' | 'done';

export interface HealthStep {
  readonly phase: HealthPhase;
  readonly title: string;
  readonly instruction: string;
  readonly secondsLeft: number;
  readonly progress: number;
}

export const HEALTH_ABORT_DISCONNECTED =
  'Se ha perdido la conexión con el adaptador y el chequeo se ha cancelado. Cuando vuelva a conectar, repítelo.';
export const HEALTH_CANCELLED = 'Chequeo cancelado. No se ha guardado nada.';

export const isEngineRunning = (rpm: number | null): boolean => rpm !== null && rpm > ENGINE_RUNNING_RPM;

export function healthCheckStep(samplesDone: number, total: number, engineSeen: boolean, intervalMs: number): HealthStep {
  const secs = (n: number): number => Math.max(0, Math.round((n * intervalMs) / 1000));
  const progress = total > 0 ? Math.min(1, samplesDone / total) : 1;
  if (samplesDone >= total) {
    return { phase: 'done', title: 'Terminado', instruction: 'Ya puedes apagar el motor si quieres.', secondsLeft: 0, progress };
  }
  if (engineSeen) {
    return {
      phase: 'idle',
      title: 'Paso 3 de 3 · Ralentí',
      instruction: 'Deja el motor al ralentí sin acelerar ni encender consumos.',
      secondsLeft: secs(total - samplesDone),
      progress
    };
  }
  if (samplesDone < IGNITION_SAMPLES) {
    return {
      phase: 'ignition',
      title: 'Paso 1 de 3 · Contacto',
      instruction: 'Pon el contacto sin arrancar el motor. Estamos midiendo la batería en reposo.',
      secondsLeft: secs(IGNITION_SAMPLES - samplesDone),
      progress
    };
  }
  return {
    phase: 'crank',
    title: 'Paso 2 de 3 · ARRANCA AHORA',
    instruction: 'Arranca el motor y déjalo al ralentí.',
    secondsLeft: secs(total - samplesDone),
    progress
  };
}
