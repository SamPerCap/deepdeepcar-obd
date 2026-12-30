import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { isOfflineAddress } from '@/config/offline_address';
import { releaseConnection } from '@/services/connection_supervisor';
import { identifyVehicle } from '@/services/own_vehicle';
import { stopTrip } from '@/services/trip_service';
import { useDeviceStore } from '@/store/device_store';
import { establishSession } from '@/services/connection_session';
import type { ConnectionProgress, ConnectionStage } from '@/lib/connection_stages';
import { errorMeta } from '@/lib/error_meta';
import { logError, logInfo } from '@/lib/logger';
import { useCopilotStore } from '@/store/copilot_store';

/** Protocol from the response header (ATH1): 7E8-7EF = CAN 11 bit, 18DAF1xx = CAN 29 bit. */
export function protocolFromEcu(ecu: string | null): string {
  if (!ecu) return 'Automático (sin cabeceras)';
  return ecu.length === 3 ? 'CAN 11 bit' : ecu.length === 8 ? 'CAN 29 bit' : 'Automático';
}

/**
 * UI step 5a — full connection with visible stages: `establishSession` (adapter) + first
 * OBD request 01 00 (ECU and protocol) + supported-PID sweep (discovery). Each stage
 * change is notified to `report`; if something fails, the current stage is reported with the error, the
 * adapter is released and the error is rethrown (the caller clears the connection state).
 * Whatever was connected or being retried is released first; the VIN then tells the own car from another.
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
  useCopilotStore.getState().reset(); // SPEC 0060: every connection the user starts begins with co-pilot mode off
  enter('searching');
  try {
    await releaseConnection();
    stack = await establishSession(address, factory, enter);
    enter('ecu_detected');
    const first = await stack.connector.sendAllEcu(Buffer.from([0x01, 0x00]));
    if (first.length === 0) throw new Error('NO DATA: la centralita no respondió a 01 00');
    const protocol = protocolFromEcu(first[0].ecu);
    enter('protocol', protocol);
    logInfo('connection_flow', 'ecu detected', { ecu: first[0].ecu, protocol });
    enter('discovering');
    const pids = await new ObdPidScanner(stack.connector).scanSupportedPids();
    const offline = isOfflineAddress(address);
    const otherCar = offline ? null : await identifyVehicle(stack.connector);
    useDeviceStore.getState().setOtherCarHash(otherCar);
    // A trip still waiting for its adapter must not go on with readings that are not from the own car.
    if (offline || otherCar) await stopTrip();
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

/** The user disconnects, or gives up on the automatic retries. */
export async function disconnectCurrent(): Promise<void> {
  await releaseConnection();
  const store = useDeviceStore.getState();
  store.setConnectionStatus('disconnected');
  store.setConnectedDeviceName(null);
}
