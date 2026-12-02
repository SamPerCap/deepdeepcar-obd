import { createVgateStack, VgateStack } from '@/infrastructure/ble/vgate_stack';
import { logInfo, logError } from '@/lib/logger';
import { selectPipeFactory } from '@/services/session_pipe_selector';
import { enqueueTransportOp } from '@/services/sensor_reader';
import { ensureConnectionSupervisor } from '@/services/connection_supervisor';
import type { ConnectionStage } from '@/lib/connection_stages';

/**
 * Establece la pila: createVgateStack → connector.connect(address) (init ELM327
 * + cabecera). Devuelve la sesión viva; lanza si connect falla (el llamador
 * limpia activeSession + status). `factory` inyectable para tests. Sin factory:
 * createVgateStack con el pipe que elige selectPipeFactory (real, grabación,
 * replay demo o simulador — SPEC 0044).
 *
 * Auditoría C1: la conexión YA NO abre la sesión UDS extendida (10 03). Muchas
 * ECU (no VAG, gateways) la rechazan y eso tumbaba la conexión entera aunque el
 * modo 01 funcionara. La sesión se abre bajo demanda en la primera lectura de
 * DID (`UDSHandler.ensureSession`), con TesterPresent por el mutex de transporte
 * mientras siga abierta; si la ECU la rechaza, se sigue en sesión por defecto.
 *
 * UI paso 5a: `onStage` informa de las etapas de esta fase (adaptador encontrado → conectando →
 * adaptador conectado); el resto las emite `connection_flow.connectWithStages`.
 *
 * Auditoría C2: arranca (idempotente) el supervisor que vigila cortes del
 * enlace de la sesión activa y reconecta con backoff.
 */
export async function establishSession(
  address: string,
  factory?: () => VgateStack,
  onStage: (stage: ConnectionStage) => void = () => undefined
): Promise<VgateStack> {
  ensureConnectionSupervisor();
  const pipeFactory = factory ? undefined : await selectPipeFactory(address);
  const stack = factory ? factory() : createVgateStack(undefined, pipeFactory);
  onStage('adapter_found');
  logInfo('connection_session', 'establishing session', { address });
  try {
    onStage('connecting'); // pipe.open + reset/init AT del ELM327
    await stack.connector.connect(address);
  } catch (error) {
    logError('connection_session', 'connect failed', { address, error: String(error) });
    // Libera el handle BLE si el pipe llegó a abrirse (init AT fallido); el error original manda.
    await Promise.resolve()
      .then(() => stack.connector.disconnect())
      .catch(() => undefined);
    throw error;
  }
  stack.handler.setKeepAliveRunner((op) => enqueueTransportOp(op, 'alert')); // P1-4: el TesterPresent no espera a la telemetría
  stack.address = address;
  onStage('adapter_connected');
  logInfo('connection_session', 'session established (OBD; UDS on demand)', { address });
  return stack;
}
