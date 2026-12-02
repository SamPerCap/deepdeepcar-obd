import { createVgateStack, VgateStack } from '@/infrastructure/ble/vgate_stack';
import { logInfo, logError } from '@/lib/logger';
import { selectPipeFactory } from '@/services/session_pipe_selector';
import { enqueueTransportOp } from '@/services/sensor_reader';
import { ensureConnectionSupervisor } from '@/services/connection_supervisor';
import type { ConnectionStage } from '@/lib/connection_stages';

/**
 * Establishes the stack: createVgateStack → connector.connect(address) (ELM327 init
 * + header). Returns the live session; throws if connect fails (the caller
 * clears activeSession + status). `factory` injectable for tests. Without factory:
 * createVgateStack with the pipe chosen by selectPipeFactory (real, recording,
 * demo replay or simulator — SPEC 0044).
 *
 * Audit C1: the connection NO LONGER opens the extended UDS session (10 03). Many
 * ECUs (non-VAG, gateways) reject it and that brought down the whole connection even though
 * mode 01 worked. The session is opened on demand on the first
 * DID read (`UDSHandler.ensureSession`), with TesterPresent through the transport mutex
 * while it stays open; if the ECU rejects it, it continues in the default session.
 *
 * UI step 5a: `onStage` reports the stages of this phase (adapter found → connecting →
 * adapter connected); the rest are emitted by `connection_flow.connectWithStages`.
 *
 * Audit C2: starts (idempotent) the supervisor that watches for link drops of the
 * active session and reconnects with backoff.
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
    onStage('connecting'); // pipe.open + ELM327 AT reset/init
    await stack.connector.connect(address);
  } catch (error) {
    logError('connection_session', 'connect failed', { address, error: String(error) });
    // Releases the BLE handle if the pipe got opened (failed AT init); the original error wins.
    await Promise.resolve()
      .then(() => stack.connector.disconnect())
      .catch(() => undefined);
    throw error;
  }
  stack.handler.setKeepAliveRunner((op) => enqueueTransportOp(op, 'alert')); // P1-4: TesterPresent does not wait for telemetry
  stack.address = address;
  onStage('adapter_connected');
  logInfo('connection_session', 'session established (OBD; UDS on demand)', { address });
  return stack;
}
