import winston from 'winston';

export interface BleConfig {
  serviceUuid: string;
  rxCharacteristicUuid: string;
  txCharacteristicUuid: string;
  scanTimeoutMs: number;
  writeTimeoutMs: number;
}

export interface AppConfig {
  nodeEnv: string;
  port: number;
  logLevel: string;
  databaseUrl: string;
  corsOrigin: string;
  /** Which device transport to bind: 'ble' (real, @stoprocent/noble — SPEC
   *  0011) or 'replay' (scripted UDS responses for hardware-free iteration
   *  — SPEC 0010). */
  deviceConnector: string;
  ble: BleConfig;
}

function readConfig(): AppConfig {
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 3000),
    logLevel: process.env.LOG_LEVEL ?? 'info',
    databaseUrl: process.env.DATABASE_URL ?? 'postgresql://coche_user:coche_dev_password@localhost:5432/coche',
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    deviceConnector: process.env.DEVICE_CONNECTOR ?? 'ble',
    ble: {
      serviceUuid: process.env.VGATE_SERVICE_UUID ?? '0000fff0-0000-1000-8000-00805f9b34fb',
      rxCharacteristicUuid: process.env.VGATE_RX_CHARACTERISTIC_UUID ?? '0000fff1-0000-1000-8000-00805f9b34fb',
      txCharacteristicUuid: process.env.VGATE_TX_CHARACTERISTIC_UUID ?? '0000fff2-0000-1000-8000-00805f9b34fb',
      scanTimeoutMs: Number(process.env.DEFAULT_BLE_SCAN_DURATION_MS ?? 10000),
      writeTimeoutMs: Number(process.env.DEFAULT_DEVICE_TIMEOUT_MS ?? 5000)
    }
  };
}

export const config: AppConfig = readConfig();

/**
 * Diagnostic code discovery defaults (SPEC 0017). These are per-call
 * operator decisions (BR6), NOT read from process.env — override them via
 * `CodeDiscoveryService.discover(input.options)`.
 */
export interface DiscoveryOptions {
  didRange: { start: number; end: number };
  delayMs: number;
  includePidScan: boolean;
  signal?: AbortSignal;
}

export const DEFAULT_DISCOVERY_OPTIONS: DiscoveryOptions = {
  didRange: { start: 0x0000, end: 0x00ff },
  delayMs: 30,
  includePidScan: true
};

/**
 * Application-wide logger. Exported as a singleton so middleware and
 * services can log consistently without constructing their own transport.
 */
export const logger = winston.createLogger({
  level: config.logLevel,
  format: winston.format.combine(winston.format.timestamp(), winston.format.json()),
  transports: [new winston.transports.Console()]
});
