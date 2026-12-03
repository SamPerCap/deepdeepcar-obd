/**
 * Abstraction over any physical device connection (BLE, Serial, ...).
 * Infrastructure adapters implement this; Application services depend
 * only on this interface (Dependency Inversion Principle).
 */
export interface IDeviceConnector {
  connect(address: string): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  /** SPEC 0057: `target` = physical address of another ECU (e.g. '7E1'); omitted = default ECU. */
  send(data: Buffer, target?: string): Promise<Buffer>;
}
