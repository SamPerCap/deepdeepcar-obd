/**
 * Abstraction over any physical device connection (BLE, Serial, ...).
 * Infrastructure adapters implement this; Application services depend
 * only on this interface (Dependency Inversion Principle).
 */
export interface IDeviceConnector {
  connect(address: string): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  send(data: Buffer): Promise<Buffer>;
}
