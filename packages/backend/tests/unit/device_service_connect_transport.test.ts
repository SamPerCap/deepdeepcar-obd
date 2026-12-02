import { DeviceService } from '@/application/services/device_service';
import { InMemoryDeviceRepository } from '@/infrastructure/repositories/in_memory_device_repository';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { DeviceNotFoundError } from '@/core/exceptions/device_errors';
import { ConnectionError } from '@/core/exceptions/connection_error';

/**
 * DeviceService.connectTransport (SPEC 0011, hardware session) — the one
 * DeviceService entry point that drives a REAL IDeviceConnector, distinct
 * from createDevice()/reconnect()/reconnectById() which stay pure
 * bookkeeping (SPEC 0005). The connector is a plain mock here; the real
 * noble-backed connector is exercised separately in
 * tests/unit/noble_ble_byte_pipe.test.ts and manually via probe_vgate.ts.
 */
describe('DeviceService.connectTransport (SPEC 0011)', () => {
  let repository: InMemoryDeviceRepository;
  let service: DeviceService;
  let connector: jest.Mocked<IDeviceConnector>;

  beforeEach(() => {
    repository = new InMemoryDeviceRepository();
    service = new DeviceService(repository);
    connector = {
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
      isConnected: jest.fn().mockReturnValue(false),
      send: jest.fn()
    };
  });

  const seedDevice = async (address = 'AA:BB:CC:DD:EE:FF', name = 'Vgate iCar Pro') => {
    const dto = await service.createDevice({ address, name, type: 'BLE' });
    return dto.id;
  };

  it('calls connector.connect() with the device address and marks it connected on success', async () => {
    const id = await seedDevice();

    const dto = await service.connectTransport(id, connector);

    expect(connector.connect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    expect(dto.status).toBe('connected');
    expect(dto.lastConnected).not.toBeNull();
  });

  it('disconnects first when the connector is already mid-session with another device', async () => {
    const id = await seedDevice();
    connector.isConnected.mockReturnValue(true);

    await service.connectTransport(id, connector);

    expect(connector.disconnect).toHaveBeenCalledTimes(1);
    expect(connector.disconnect.mock.invocationCallOrder[0]).toBeLessThan(
      connector.connect.mock.invocationCallOrder[0]
    );
  });

  it('does not call disconnect() when the connector was not already connected', async () => {
    const id = await seedDevice();

    await service.connectTransport(id, connector);

    expect(connector.disconnect).not.toHaveBeenCalled();
  });

  it('propagates the connector error and never re-saves the device (lastConnected unchanged)', async () => {
    // createDevice() already marks the device 'connected' as bookkeeping
    // (SPEC 0005, unchanged) — the meaningful assertion here is that a
    // failed connectTransport() never reaches markConnectedAndSave(), so
    // lastConnected is not bumped to a newer timestamp.
    const id = await seedDevice();
    const before = await service.getDevice(id);
    const failure = new ConnectionError('No se encontró el dispositivo BLE tras escanear.');
    connector.connect.mockRejectedValue(failure);

    await expect(service.connectTransport(id, connector)).rejects.toBe(failure);

    const after = await service.getDevice(id);
    expect(after.lastConnected).toBe(before.lastConnected);
  });

  it('rejects with DeviceNotFoundError for an unknown id, without touching the connector', async () => {
    await expect(service.connectTransport('does-not-exist', connector)).rejects.toBeInstanceOf(
      DeviceNotFoundError
    );
    expect(connector.connect).not.toHaveBeenCalled();
  });
});
