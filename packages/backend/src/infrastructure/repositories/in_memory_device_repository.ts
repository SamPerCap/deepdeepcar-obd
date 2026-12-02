import { injectable } from 'inversify';
import { Device } from '@/core/entities/device';
import { IDeviceRepository } from '@/core/interfaces/device_repository';

/**
 * In-memory IDeviceRepository implementation.
 *
 * Used as the default binding today so integration tests (and local dev)
 * don't require a running PostgreSQL instance, matching the pattern already
 * used by HealthCheckService. Swapping in a TypeORM-backed repository later
 * is a one-line rebind in di_container.ts (OCP/DIP) — DeviceService never
 * changes.
 */
@injectable()
export class InMemoryDeviceRepository implements IDeviceRepository {
  private readonly devicesByAddress = new Map<string, Device>();

  async save(device: Device): Promise<Device> {
    this.devicesByAddress.set(device.address.value, device);
    return device;
  }

  async findAll(): Promise<Device[]> {
    return [...this.devicesByAddress.values()].sort((a, b) => {
      const aTime = a.lastConnected?.getTime() ?? 0;
      const bTime = b.lastConnected?.getTime() ?? 0;
      return bTime - aTime;
    });
  }

  async findByAddress(address: string): Promise<Device | null> {
    return this.devicesByAddress.get(address.toUpperCase()) ?? null;
  }

  async findById(id: string): Promise<Device | null> {
    for (const device of this.devicesByAddress.values()) {
      if (device.id === id) {
        return device;
      }
    }
    return null;
  }

  async delete(id: string): Promise<void> {
    for (const [address, device] of this.devicesByAddress.entries()) {
      if (device.id === id) {
        this.devicesByAddress.delete(address);
        return;
      }
    }
  }
}
