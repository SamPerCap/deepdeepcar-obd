import 'reflect-metadata';
import { Container } from 'inversify';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { ISensorParser } from '@/core/interfaces/sensor_parser';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { DidCodec } from '@/core/interfaces/did_codec';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { NobleBleBytePipe } from '@/infrastructure/ble/noble_ble_byte_pipe';
import { ReplayDeviceConnector } from '@/infrastructure/replay_device_connector';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { SensorReadingService } from '@/application/services/sensor_reading_service';
import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import { IUdsDidScanner } from '@/core/interfaces/uds_did_scanner';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { FileCodeCatalogRepository } from '@/infrastructure/file_code_catalog_repository';
import { CodeDiscoveryService } from '@/application/services/code_discovery_service';
import { config } from '@/config';
import { TYPES } from '@/di_types';

// Re-exported for convenience: existing consumers/tests import TYPES from
// here; decorated classes import from '@/di_types' to avoid the cycle.
export { TYPES };

/**
 * Root DI container. Consumers (e.g. ScanService) depend only on the
 * interface (TYPES.DeviceConnector), never on the concrete class — so
 * swapping transports later is a one-line rebind here, with zero changes
 * to consumers (OCP/DIP).
 *
 * ProtocolHandler binding is added once its concrete adapter (UDSHandler)
 * is implemented in a later SPEC.
 */
export function createContainer(): Container {
  const container = new Container();

  // Device transport is selectable (SPEC 0010): 'replay' binds a scripted
  // connector for hardware-free iteration; anything else binds the real
  // ELM327-over-BLE stack (SPEC 0011: Elm327DeviceConnector over a noble
  // BleBytePipe). One-line swap thanks to DIP — consumers see only the
  // interface.
  if (config.deviceConnector === 'replay') {
    container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(ReplayDeviceConnector).inSingletonScope();
  } else {
    container
      .bind<BleBytePipe>(TYPES.BleBytePipe)
      .toDynamicValue(() => new NobleBleBytePipe(config.ble))
      .inSingletonScope();
    container.bind<IDeviceConnector>(TYPES.DeviceConnector).to(Elm327DeviceConnector).inSingletonScope();
  }

  // toDynamicValue (not .to()): ODXTranslator's constructor takes plain data
  // (a formula Map), not injected services, so it doesn't need @injectable/
  // reflect-metadata — the factory just builds it directly. inSingletonScope
  // ensures the JSON catalog is read and Zod-validated exactly once, and
  // fails fast at container creation if the catalog is malformed.
  container
    .bind<ISensorParser>(TYPES.SensorParser)
    .toDynamicValue(() => new ODXTranslator(loadOdxFormulas()))
    .inSingletonScope();

  // toDynamicValue (not .to()): MapDidCodec takes plain data (a DID→bytes
  // map), not injected services — same rationale as ODXTranslator above.
  container
    .bind<DidCodec>(TYPES.DidCodec)
    .toDynamicValue(() => new MapDidCodec(defaultDidMap()))
    .inSingletonScope();

  container.bind<IProtocolHandler>(TYPES.ProtocolHandler).to(UDSHandler).inSingletonScope();
  container
    .bind<SensorReadingService>(TYPES.SensorReadingService)
    .to(SensorReadingService)
    .inSingletonScope();

  // Diagnostic code discovery (SPEC 0017). Scanners inject services
  // (connector / protocol) → decorated @injectable, use .to().
  container.bind<IObdPidScanner>(TYPES.ObdPidScanner).to(ObdPidScanner).inSingletonScope();
  container.bind<IUdsDidScanner>(TYPES.UdsDidScanner).to(UdsDidScanner).inSingletonScope();

  // Repository takes a plain path (baseDir), not injected services →
  // toDynamicValue, same rationale as ODXTranslator/MapDidCodec above.
  container
    .bind<ICodeCatalogRepository>(TYPES.CodeCatalogRepository)
    .toDynamicValue(() => new FileCodeCatalogRepository())
    .inSingletonScope();

  container
    .bind<CodeDiscoveryService>(TYPES.CodeDiscoveryService)
    .to(CodeDiscoveryService)
    .inSingletonScope();

  return container;
}

export const container = createContainer();
