import { InMemoryDeviceRepository } from '@/infrastructure/repositories/in_memory_device_repository';
import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';

/**
 * SPEC 0005 (Device Management API & Persistence) — D4/D5: `findById` and
 * `delete` on `InMemoryDeviceRepository`. No second index: `findById`/`delete`
 * iterate the existing address-keyed Map (few devices, O(n) is fine).
 */
describe('InMemoryDeviceRepository — findById/delete (SPEC 0005)', () => {
  let repository: InMemoryDeviceRepository;

  beforeEach(() => {
    repository = new InMemoryDeviceRepository();
  });

  const makeDevice = (mac: string, name: string) =>
    Device.create({ name, address: BLEAddress.create(mac) });

  it('CA1: findById returns the saved device on a hit', async () => {
    const device = makeDevice('AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro');
    await repository.save(device);

    const found = await repository.findById(device.id);

    expect(found).not.toBeNull();
    expect(found!.id).toBe(device.id);
  });

  it('CA2: findById returns null on a miss', async () => {
    const found = await repository.findById('does-not-exist');

    expect(found).toBeNull();
  });

  it('CA6: delete removes the device — findById(id) is null and findAll omits it', async () => {
    const device = makeDevice('AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro');
    await repository.save(device);

    await repository.delete(device.id);

    expect(await repository.findById(device.id)).toBeNull();
    const all = await repository.findAll();
    expect(all.find((d) => d.id === device.id)).toBeUndefined();
  });

  it('D5: delete of a non-existent id is a no-op (does not throw, does not change findAll)', async () => {
    const device = makeDevice('AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro');
    await repository.save(device);

    await expect(repository.delete('ghost-id')).resolves.not.toThrow();
    const all = await repository.findAll();
    expect(all).toHaveLength(1);
  });

  it('CA6/regression: findAll keeps ordering by lastConnected DESC after a delete', async () => {
    // Fake timers so each markConnected() lands on a distinct, ordered
    // timestamp — three real new Date() calls can tie within the same ms
    // and make the DESC ordering non-deterministic (design §5 timer note).
    jest.useFakeTimers();
    try {
      const older = makeDevice('11:11:11:11:11:11', 'Older Device');
      const newer = makeDevice('22:22:22:22:22:22', 'Newer Device');
      const toRemove = makeDevice('33:33:33:33:33:33', 'Removed Device');

      jest.setSystemTime(new Date('2026-07-04T10:00:00.000Z'));
      older.markConnected();
      await repository.save(older);
      jest.setSystemTime(new Date('2026-07-04T10:00:01.000Z'));
      toRemove.markConnected();
      await repository.save(toRemove);
      jest.setSystemTime(new Date('2026-07-04T10:00:02.000Z'));
      newer.markConnected();
      await repository.save(newer);

      await repository.delete(toRemove.id);

      const all = await repository.findAll();
      expect(all).toHaveLength(2);
      expect(all[0].id).toBe(newer.id);
      expect(all[1].id).toBe(older.id);
    } finally {
      jest.useRealTimers();
    }
  });
});
