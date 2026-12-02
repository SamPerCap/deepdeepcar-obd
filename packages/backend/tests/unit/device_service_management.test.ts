import { DeviceService } from '@/application/services/device_service';
import { InMemoryDeviceRepository } from '@/infrastructure/repositories/in_memory_device_repository';
import { DeviceNotFoundError, InvalidDevicePayloadError } from '@/core/exceptions/device_errors';

/**
 * SPEC 0005 (Device Management API & Persistence) — DeviceService management
 * methods: getDevice, updateDevice, deleteDevice, reconnectById.
 *
 * Uses the real InMemoryDeviceRepository (pure in-memory, no I/O) instead of
 * a mock, per the design doc's recommendation.
 */
describe('DeviceService — management methods (SPEC 0005)', () => {
  let repository: InMemoryDeviceRepository;
  let service: DeviceService;

  beforeEach(() => {
    repository = new InMemoryDeviceRepository();
    service = new DeviceService(repository);
  });

  const seedDevice = async (address = 'AA:BB:CC:DD:EE:FF', name = 'Vgate iCar Pro') => {
    const dto = await service.createDevice({ address, name, type: 'BLE' });
    return dto.id;
  };

  describe('getDevice', () => {
    it('CA1: returns the DTO for an existing id, including isFavorite', async () => {
      const id = await seedDevice();

      const dto = await service.getDevice(id);

      expect(dto.id).toBe(id);
      expect(dto.isFavorite).toBe(false);
    });

    it('CA2: rejects with DeviceNotFoundError (404) for a non-existent id', async () => {
      await expect(service.getDevice('does-not-exist')).rejects.toBeInstanceOf(DeviceNotFoundError);
      await expect(service.getDevice('does-not-exist')).rejects.toMatchObject({ statusCode: 404 });
    });
  });

  describe('updateDevice', () => {
    it('CA3: updates name', async () => {
      const id = await seedDevice();

      const dto = await service.updateDevice(id, { name: 'Renamed Device' });

      expect(dto.name).toBe('Renamed Device');
    });

    it('CA4: updates isFavorite', async () => {
      const id = await seedDevice();

      const dto = await service.updateDevice(id, { isFavorite: true });

      expect(dto.isFavorite).toBe(true);
    });

    it('CA5: rejects with InvalidDevicePayloadError (400) when name is empty/whitespace', async () => {
      const id = await seedDevice();

      await expect(service.updateDevice(id, { name: '  ' })).rejects.toBeInstanceOf(InvalidDevicePayloadError);
      await expect(service.updateDevice(id, { name: '  ' })).rejects.toMatchObject({ statusCode: 400 });
    });

    it('CA5: rejects with InvalidDevicePayloadError (400) when isFavorite is not a boolean', async () => {
      const id = await seedDevice();

      await expect(service.updateDevice(id, { isFavorite: 'x' })).rejects.toBeInstanceOf(InvalidDevicePayloadError);
      await expect(service.updateDevice(id, { isFavorite: 'x' })).rejects.toMatchObject({ statusCode: 400 });
    });

    it('D9: an empty patch {} is a 200 no-op — DTO unchanged', async () => {
      const id = await seedDevice('AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro');

      const dto = await service.updateDevice(id, {});

      expect(dto.name).toBe('Vgate iCar Pro');
      expect(dto.isFavorite).toBe(false);
    });

    it('CA2/D8: rejects with DeviceNotFoundError (404) before validating the patch, for a non-existent id', async () => {
      await expect(service.updateDevice('does-not-exist', { name: 'Whatever' })).rejects.toBeInstanceOf(
        DeviceNotFoundError
      );
    });
  });

  describe('deleteDevice', () => {
    it('CA6: deletes an existing device — subsequent getDevice rejects with 404', async () => {
      const id = await seedDevice();

      await expect(service.deleteDevice(id)).resolves.toBeUndefined();
      await expect(service.getDevice(id)).rejects.toBeInstanceOf(DeviceNotFoundError);
    });

    it('CA7: rejects with DeviceNotFoundError (404) for a non-existent id', async () => {
      await expect(service.deleteDevice('does-not-exist')).rejects.toBeInstanceOf(DeviceNotFoundError);
    });
  });

  describe('reconnectById', () => {
    it('CA8: marks the device connected and advances lastConnected', async () => {
      const id = await seedDevice();

      const dto = await service.reconnectById(id);

      expect(dto.status).toBe('connected');
      expect(dto.lastConnected).not.toBeNull();
    });

    it('CA8: rejects with DeviceNotFoundError (404) for a non-existent id', async () => {
      await expect(service.reconnectById('does-not-exist')).rejects.toBeInstanceOf(DeviceNotFoundError);
    });
  });
});
