import type { PipeFactory } from '@/infrastructure/ble/vgate_stack';
import { RecordingBleBytePipe } from '@/infrastructure/recording/recording_byte_pipe';
import { ReplayBleBytePipe } from '@/infrastructure/recording/replay_byte_pipe';
import { SessionTraceSchema, TRACE_FORMAT, TRACE_VERSION, type SessionTrace } from '@/core/value_objects/session_trace';
import {
  MAX_RECORDING_SESSIONS,
  SqliteTraceSink,
  createRecordingSession,
  getRecordingEnabled,
  purgeOldRecordings
} from '@/services/session_recording_repository';
import { logInfo, logWarn, logZodError } from '@/lib/logger';
import { setLogContext } from '@/lib/log_context';
import { SimulatedEcuPipe } from '@/infrastructure/simulation/simulated_ecu_pipe';
import { SCENARIOS, type ScenarioId } from '@/infrastructure/simulation/vehicle_model';
import appJson from '../../app.json';
import demoTraceJson from '../../assets/traces/demo_gasolina.json';

export const APP_VERSION: string = appJson.expo.version;
/** Dirección ficticia con la que la UI conecta en modo demo (no hay adaptador). */
export const DEMO_ADDRESS = 'DEMO';
/** Prefijo de dirección del simulador de ECU: `SIM:<escenario>` (sin adaptador). */
export const SIM_ADDRESS_PREFIX = 'SIM:';
export function simAddress(id: ScenarioId): string {
  return SIM_ADDRESS_PREFIX + id;
}
/** Escenario de una dirección `SIM:…`; null si no es del simulador o el escenario no existe. */
export function scenarioFromAddress(address: string): ScenarioId | null {
  if (!address.startsWith(SIM_ADDRESS_PREFIX)) return null;
  const id = address.slice(SIM_ADDRESS_PREFIX.length);
  return id in SCENARIOS ? (id as ScenarioId) : null;
}

let demoTrace: SessionTrace | null = null;
/** Traza de demo sintética empaquetada (generada por scripts/generate_demo_trace.js), validada una vez. */
export function getDemoTrace(): SessionTrace {
  if (!demoTrace) {
    const parsed = SessionTraceSchema.safeParse(demoTraceJson);
    if (!parsed.success) {
      logZodError('session_pipe', parsed.error, { source: 'demo_gasolina.json' });
      throw parsed.error;
    }
    demoTrace = parsed.data;
  }
  return demoTrace;
}

const realPipe: PipeFactory = (createReal) => createReal();

/**
 * SPEC 0044 — elige el pipe: Replay (address === DEMO_ADDRESS), Recording(Real)
 * (grabar sesiones; purga la retención aquí, §36) o Real. Si leer los ajustes o
 * preparar la grabación falla, cae al pipe real: grabar nunca impide conectar.
 */
export async function selectPipeFactory(address: string): Promise<PipeFactory> {
  setLogContext({ sessionId: null });
  try {
    // Solo la conexión demo explícita replaya: una reconexión a un adaptador real nunca recibe datos sintéticos.
    if (address === DEMO_ADDRESS) {
      logInfo('session_pipe', 'demo mode: replay pipe');
      const trace = getDemoTrace();
      return () => new ReplayBleBytePipe(trace);
    }
    // Simulador: sustituye al pipe real; si «Grabar sesiones» está activo, también se graba (sirve para generar trazas).
    const scenario = scenarioFromAddress(address);
    const base: PipeFactory = scenario
      ? () => new SimulatedEcuPipe(scenario)
      : realPipe;
    if (scenario) logInfo('session_pipe', 'simulator mode', { scenario });
    else if (address.startsWith(SIM_ADDRESS_PREFIX)) logWarn('session_pipe', 'unknown simulator scenario; using real pipe', { address });
    if (!(await getRecordingEnabled())) return base;
    await purgeOldRecordings(MAX_RECORDING_SESSIONS - 1);
    const sessionId = await createRecordingSession({
      format: TRACE_FORMAT,
      version: TRACE_VERSION,
      startedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      adapter: { address },
      note: ''
    });
    setLogContext({ sessionId });
    logInfo('session_pipe', 'recording session', { sessionId });
    return (createReal) => new RecordingBleBytePipe(base(createReal), new SqliteTraceSink(sessionId));
  } catch (error) {
    logWarn('session_pipe', 'pipe selection failed; using real pipe', { error: String(error) });
    return realPipe;
  }
}
