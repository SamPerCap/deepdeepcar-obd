import { getSharedBleManager } from '@/infrastructure/ble/shared_ble_manager';
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ReactNativeBleBytePipe, ReactNativeBleBytePipeOptions } from '@/infrastructure/ble/react_native_ble_byte_pipe';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { LoggingBleBytePipe } from '@/infrastructure/ble/logging_byte_pipe';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';

/**
 * Vgate iCar Pro / generic ELM327-BLE timeouts (SPEC 0024 RF7). El perfil GATT
 * (servicio + características RX/TX) ya NO se fija aquí: el pipe lo auto-descubre
 * al conectar, así funciona con cualquier variante de firmware del Vgate
 * (FFF0/FFF1/FFF2, FFE0/FFE1, 18F0/2AF0/2AF1…) sin configuración.
 */
export const DEFAULT_VGATE_BLE_OPTIONS: ReactNativeBleBytePipeOptions = {
  connectTimeoutMs: 10000,
  writeTimeoutMs: 3000
};

export interface VgateStack {
  connector: Elm327DeviceConnector;
  handler: UDSHandler;
  /** Dirección con la que se estableció (la usa la reconexión automática, C2). */
  address?: string;
}

/**
 * Wires the full ELM327/UDS stack over the real react-native-ble-plx
 * transport (RF7 hardware probe). A fresh pipe per call (sobre el BleManager compartido, C3) keeps
 * this stateless from the caller's perspective -- call once per probe
 * attempt, then connector.disconnect() when done.
 */
/** SPEC 0044: construye el pipe; recibe la factoría del pipe real para poder decorarlo (grabación) o ignorarlo (replay). */
export type PipeFactory = (createReal: () => BleBytePipe) => BleBytePipe;

export function createVgateStack(
  options: ReactNativeBleBytePipeOptions = DEFAULT_VGATE_BLE_OPTIONS,
  pipeFactory: PipeFactory = (createReal) => createReal()
): VgateStack {
  // SPEC 0054: el log de peticiones envuelve todo (también la grabación y el replay).
  const pipe = new LoggingBleBytePipe(pipeFactory(() => new ReactNativeBleBytePipe(getSharedBleManager(), options)));
  const connector = new Elm327DeviceConnector(pipe);
  const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
  return { connector, handler };
}
