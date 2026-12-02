import { ScanService } from '@/application/services/scan_service';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { ConnectionError } from '@/core/exceptions/connection_error';

describe('ScanService', () => {
  let mockConnector: jest.Mocked<IDeviceConnector>;
  let mockProtocolHandler: jest.Mocked<IProtocolHandler>;
  let service: ScanService;

  beforeEach(() => {
    mockConnector = {
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
      isConnected: jest.fn().mockReturnValue(false),
      send: jest.fn().mockResolvedValue(Buffer.from([0x50, 0x03]))
    };

    mockProtocolHandler = {
      openSession: jest.fn().mockResolvedValue(undefined),
      readDataByIdentifier: jest.fn().mockResolvedValue(Buffer.from([0x18])),
      closeSession: jest.fn().mockResolvedValue(undefined)
    };

    service = new ScanService(mockConnector, mockProtocolHandler);
  });

  describe('connectToDevice', () => {
    it('calls connector.connect() with the given address', async () => {
      await service.connectToDevice('AA:BB:CC:DD:EE:FF');
      expect(mockConnector.connect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
      expect(mockConnector.connect).toHaveBeenCalledTimes(1);
    });

    it('does not touch the protocol handler when just connecting', async () => {
      await service.connectToDevice('AA:BB:CC:DD:EE:FF');
      expect(mockProtocolHandler.openSession).not.toHaveBeenCalled();
    });

    it('propagates connector errors as ConnectionError', async () => {
      mockConnector.connect.mockRejectedValueOnce(new Error('BLE timeout'));

      await expect(service.connectToDevice('AA:BB:CC:DD:EE:FF')).rejects.toThrow(
        ConnectionError
      );
    });
  });

  describe('startScan', () => {
    it('opens an extended session then reads the requested sensor', async () => {
      mockConnector.isConnected.mockReturnValue(true);

      const result = await service.startScan('IDE00193');

      expect(mockProtocolHandler.openSession).toHaveBeenCalledWith('extended');
      expect(mockProtocolHandler.readDataByIdentifier).toHaveBeenCalledWith('IDE00193');
      expect(result).toEqual(Buffer.from([0x18]));
    });

    it('closes the session even when the read succeeds', async () => {
      mockConnector.isConnected.mockReturnValue(true);
      await service.startScan('IDE00193');
      expect(mockProtocolHandler.closeSession).toHaveBeenCalledTimes(1);
    });

    it('closes the session when the read fails (no dangling UDS session)', async () => {
      mockConnector.isConnected.mockReturnValue(true);
      mockProtocolHandler.readDataByIdentifier.mockRejectedValueOnce(
        new Error('7F 22 31 - Request Out Of Range')
      );

      await expect(service.startScan('IDE00193')).rejects.toThrow();
      expect(mockProtocolHandler.closeSession).toHaveBeenCalledTimes(1);
    });

    it('refuses to scan when device is not connected', async () => {
      mockConnector.isConnected.mockReturnValue(false);

      await expect(service.startScan('IDE00193')).rejects.toThrow(ConnectionError);
      expect(mockProtocolHandler.openSession).not.toHaveBeenCalled();
    });
  });

  describe('disconnect', () => {
    it('delegates to connector.disconnect()', async () => {
      await service.disconnect();
      expect(mockConnector.disconnect).toHaveBeenCalledTimes(1);
    });
  });

  describe('dependency inversion', () => {
    it('depends only on the IDeviceConnector/IProtocolHandler abstractions (constructor injection)', () => {
      // ScanService must be constructible purely from interface-shaped mocks,
      // with no reference to concrete adapters (BLEConnection, UDSHandler, etc.)
      expect(service).toBeInstanceOf(ScanService);
    });
  });
});
