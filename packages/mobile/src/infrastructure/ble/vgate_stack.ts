import { getSharedBleManager } from '@/infrastructure/ble/shared_ble_manager';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ReactNativeBleBytePipe, ReactNativeBleBytePipeOptions } from '@/infrastructure/ble/react_native_ble_byte_pipe';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { LoggingBleBytePipe } from '@/infrastructure/ble/logging_byte_pipe';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';

/**
 * Vgate iCar Pro / generic ELM327-BLE timeouts (SPEC 0024 RF7). El perfil GATT
 * (service + RX/TX characteristics) is NO longer fixed here: the pipe auto-discovers it
 * on connect, so it works with any Vgate firmware variant
 * (FFF0/FFF1/FFF2, FFE0/FFE1, 18F0/2AF0/2AF1...) without configuration.
 */
export const DEFAULT_VGATE_BLE_OPTIONS: ReactNativeBleBytePipeOptions = {
  connectTimeoutMs: 10000,
  writeTimeoutMs: 3000
};

export interface VgateStack {
  connector: Elm327DeviceConnector;
  handler: UDSHandler;
  /** Address it was established with (used by automatic reconnection, C2). */
  address?: string;
}

/**
 * Wires the full ELM327/UDS stack over the real react-native-ble-plx
 * transport (RF7 hardware probe). A fresh pipe per call (on the shared BleManager, C3) keeps
 * this stateless from the caller's perspective -- call once per probe
 * attempt, then connector.disconnect() when done.
 */
/** SPEC 0044: builds the pipe; receives the real pipe factory so it can decorate it (recording) or ignore it (replay). */
export type PipeFactory = (createReal: () => BleBytePipe) => BleBytePipe;

export function createVgateStack(
  options: ReactNativeBleBytePipeOptions = DEFAULT_VGATE_BLE_OPTIONS,
  pipeFactory: PipeFactory = (createReal) => createReal()
): VgateStack {
  // SPEC 0054: the request log wraps everything (including recording and replay).
  const pipe = new LoggingBleBytePipe(pipeFactory(() => new ReactNativeBleBytePipe(getSharedBleManager(), options)));
  const connector = new Elm327DeviceConnector(pipe);
  const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
  return { connector, handler };
}
