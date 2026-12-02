import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { ConnectionError } from '@/core/exceptions/connection_error';

/**
 * Orchestrates connecting to a device and reading a sensor via a
 * diagnostic protocol session. Depends only on abstractions
 * (IDeviceConnector, IProtocolHandler) — concrete adapters are injected
 * (Dependency Inversion Principle).
 */
export class ScanService {
  constructor(
    private readonly connector: IDeviceConnector,
    private readonly protocolHandler: IProtocolHandler
  ) {}

  async connectToDevice(address: string): Promise<void> {
    try {
      await this.connector.connect(address);
    } catch (error) {
      throw new ConnectionError(`Failed to connect to device at ${address}`, error);
    }
  }

  async startScan(did: string): Promise<Buffer> {
    if (!this.connector.isConnected()) {
      throw new ConnectionError('Cannot start scan: device is not connected.');
    }

    await this.protocolHandler.openSession('extended');
    try {
      return await this.protocolHandler.readDataByIdentifier(did);
    } finally {
      await this.protocolHandler.closeSession();
    }
  }

  async disconnect(): Promise<void> {
    await this.connector.disconnect();
  }
}
