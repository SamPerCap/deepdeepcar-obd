/**
 * Symbolic identifiers for Inversify bindings. Using symbols (not string
 * literals) avoids collisions between unrelated bindings that happen to
 * share a name.
 *
 * Lives in its own module (not di_container.ts) so classes decorated with
 * @inject(TYPES.x) can import it without creating a circular dependency
 * with the container, which imports those classes to bind them.
 */
export const TYPES = {
  DeviceConnector: Symbol.for('DeviceConnector'),
  ProtocolHandler: Symbol.for('ProtocolHandler'),
  SensorParser: Symbol.for('SensorParser'),
  DidCodec: Symbol.for('DidCodec'),
  SensorReadingService: Symbol.for('SensorReadingService'),
  BleBytePipe: Symbol.for('BleBytePipe'),
  ObdPidScanner: Symbol.for('ObdPidScanner'),
  UdsDidScanner: Symbol.for('UdsDidScanner'),
  CodeCatalogRepository: Symbol.for('CodeCatalogRepository'),
  CodeDiscoveryService: Symbol.for('CodeDiscoveryService')
} as const;
