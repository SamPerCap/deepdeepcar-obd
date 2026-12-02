import { Device } from '@/core/entities/device';

/**
 * Persistence abstraction for Device. Application services depend only on
 * this interface (DIP) — the concrete adapter (in-memory today, TypeORM/
 * Postgres later) can be swapped without touching DeviceService.
 */
export interface IDeviceRepository {
  save(device: Device): Promise<Device>;
  findAll(): Promise<Device[]>;
  findByAddress(address: string): Promise<Device | null>;
  findById(id: string): Promise<Device | null>;
  delete(id: string): Promise<void>;
}
