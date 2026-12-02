import { humanizeError } from '@/lib/humanize_error';

/**
 * UI paso 5a — etapas visibles de la conexión, en el orden real de `services/connection_flow.ts`
 * (pipe elegido → `pipe.open` + init AT → primera petición OBD con cabeceras → barrido de PIDs).
 */
export const CONNECTION_STAGES = [
  'searching',
  'adapter_found',
  'connecting',
  'adapter_connected',
  'ecu_detected',
  'protocol',
  'discovering',
  'ready'
] as const;
export type ConnectionStage = (typeof CONNECTION_STAGES)[number];

export const STAGE_LABEL: Readonly<Record<ConnectionStage, string>> = {
  searching: 'Buscando adaptador',
  adapter_found: 'Adaptador encontrado',
  connecting: 'Conectando',
  adapter_connected: 'Adaptador conectado',
  ecu_detected: 'ECU detectada',
  protocol: 'Identificando protocolo',
  discovering: 'Descubriendo datos',
  ready: 'Lectura disponible'
};

/** `stage` = etapa en curso (o la que falló si `failure`); `ready` sin fallo = terminado. */
export interface ConnectionProgress {
  readonly stage: ConnectionStage;
  readonly failure: unknown;
  /** Detalle opcional de la etapa (p. ej. protocolo identificado, nº de PIDs). */
  readonly detail?: string;
}

export type StepState = 'done' | 'active' | 'failed' | 'pending';
const STEP_ICON: Readonly<Record<StepState, string>> = { done: '✓', active: '…', failed: '✕', pending: '·' };

export interface ConnectionStepView {
  readonly stage: ConnectionStage;
  readonly label: string;
  readonly state: StepState;
  readonly icon: string;
}

export interface ConnectionStepsView {
  readonly steps: readonly ConnectionStepView[];
  readonly finished: boolean;
  readonly failure: { readonly lastOk: string | null; readonly failedAt: string; readonly cause: string } | null;
}

export function connectionStepsView(p: ConnectionProgress): ConnectionStepsView {
  const failed = p.failure !== null && p.failure !== undefined;
  const at = CONNECTION_STAGES.indexOf(p.stage);
  const finished = !failed && p.stage === 'ready';
  const steps = CONNECTION_STAGES.map((stage, i): ConnectionStepView => {
    const state: StepState =
      i < at || (finished && i === at) ? 'done' : i === at ? (failed ? 'failed' : 'active') : 'pending';
    return { stage, label: STAGE_LABEL[stage], state, icon: STEP_ICON[state] };
  });
  return {
    steps,
    finished,
    failure: failed
      ? {
          lastOk: at > 0 ? STAGE_LABEL[CONNECTION_STAGES[at - 1]] : null,
          failedAt: STAGE_LABEL[p.stage],
          cause: humanizeError(p.failure)
        }
      : null
  };
}
