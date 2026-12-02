import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { establishSession } from '@/services/connection_session';
import type { ConnectionProgress, ConnectionStage } from '@/lib/connection_stages';
import { errorMeta } from '@/lib/error_meta';
import { logError, logInfo } from '@/lib/logger';

/** Protocolo según la cabecera de la respuesta (ATH1): 7E8-7EF = CAN 11 bit, 18DAF1xx = CAN 29 bit. */
export function protocolFromEcu(ecu: string | null): string {
  if (!ecu) return 'Automático (sin cabeceras)';
  return ecu.length === 3 ? 'CAN 11 bit' : ecu.length === 8 ? 'CAN 29 bit' : 'Automático';
}

/**
 * UI paso 5a — conexión completa con etapas visibles: `establishSession` (adaptador) + primera
 * petición OBD 01 00 (ECU y protocolo) + barrido de PIDs soportados (descubrimiento). Cada cambio
 * de etapa se notifica a `report`; si algo falla, se notifica la etapa en curso con el error, se
 * libera el adaptador y se relanza (el llamador limpia el estado de conexión).
 */
export async function connectWithStages(
  address: string,
  report: (p: ConnectionProgress) => void,
  factory?: () => VgateStack
): Promise<VgateStack> {
  let current: ConnectionStage = 'searching';
  const enter = (stage: ConnectionStage, detail?: string): void => {
    current = stage;
    report({ stage, failure: null, detail });
  };
  let stack: VgateStack | null = null;
  enter('searching');
  try {
    stack = await establishSession(address, factory, enter);
    enter('ecu_detected');
    const first = await stack.connector.sendAllEcu(Buffer.from([0x01, 0x00]));
    if (first.length === 0) throw new Error('NO DATA: la centralita no respondió a 01 00');
    const protocol = protocolFromEcu(first[0].ecu);
    enter('protocol', protocol);
    logInfo('connection_flow', 'ecu detected', { ecu: first[0].ecu, protocol });
    enter('discovering');
    const pids = await new ObdPidScanner(stack.connector).scanSupportedPids();
    enter('ready', `${pids.length} datos estándar disponibles · ${protocol}`);
    return stack;
  } catch (error) {
    logError('connection_flow', 'connection failed', { stage: current, ...errorMeta(error) });
    report({ stage: current, failure: error });
    if (stack && current !== 'searching') {
      await stack.connector.disconnect().catch(() => undefined);
    }
    throw error;
  }
}
