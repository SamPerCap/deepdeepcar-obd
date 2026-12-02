import { z } from 'zod';
import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';
import { IDeviceRepository } from '@/core/interfaces/device_repository';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { InvalidBLEAddressError } from '@/core/exceptions/parse_error';
import {
  InvalidDevicePayloadError,
  DuplicateDeviceError,
  DeviceNotFoundError
} from '@/core/exceptions/device_errors';
import { DeviceDTO } from '@deepdeepcar/shared';

const createDeviceSchema = z.object({
  address: z.string().min(1, 'address is required'),
  name: z.string().trim().min(1, 'name is required'),
  type: z.enum(['BLE', 'Serial', 'WiFi']).default('BLE')
});

export type CreateDeviceInput = z.infer<typeof createDeviceSchema>;

const updateDeviceSchema = z.object({
  name: z.string().trim().min(1, 'name must not be empty').optional(),
  isFavorite: z.boolean().optional()
});

export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;

/**
 * Orchestrates device registration and lookup (RF5, RF6, BR3, BR4).
 * Validates input (shape) before touching the domain (BLEAddress parsing)
 * or the repository — mirrors ScanService's "fail fast, translate to a
 * typed error" style.
 */
export class DeviceService {
  constructor(private readonly repository: IDeviceRepository) {}

  async createDevice(input: unknown): Promise<DeviceDTO> {
    const payload = this.parsePayload(input);
    const address = this.parseAddress(payload.address);

    const existing = await this.repository.findByAddress(address.value);
    const candidate = Device.create({ name: payload.name, address });

    if (existing && candidate.isDuplicate(existing)) {
      throw new DuplicateDeviceError(address.value);
    }

    candidate.markConnected();
    const saved = await this.repository.save(candidate);
    return DeviceService.toDTO(saved);
  }

  async getDevices(): Promise<DeviceDTO[]> {
    const devices = await this.repository.findAll();
    return devices.map(DeviceService.toDTO);
  }

  async reconnect(rawAddress: unknown): Promise<DeviceDTO> {
    if (typeof rawAddress !== 'string' || rawAddress.length === 0) {
      throw new InvalidDevicePayloadError('address is required');
    }

    const address = this.parseAddress(rawAddress);
    const device = await this.repository.findByAddress(address.value);
    if (!device) {
      throw new DeviceNotFoundError(address.value);
    }

    return this.markConnectedAndSave(device);
  }

  async getDevice(id: string): Promise<DeviceDTO> {
    const device = await this.requireDevice(id);
    return DeviceService.toDTO(device);
  }

  async updateDevice(id: string, patch: unknown): Promise<DeviceDTO> {
    const device = await this.requireDevice(id);
    const data = this.parseUpdatePayload(patch);
    if (data.name !== undefined) {
      device.rename(data.name);
    }
    if (data.isFavorite !== undefined) {
      device.setFavorite(data.isFavorite);
    }
    const saved = await this.repository.save(device);
    return DeviceService.toDTO(saved);
  }

  async deleteDevice(id: string): Promise<void> {
    await this.requireDevice(id);
    await this.repository.delete(id);
  }

  async reconnectById(id: string): Promise<DeviceDTO> {
    const device = await this.requireDevice(id);
    return this.markConnectedAndSave(device);
  }

  /**
   * Drives the REAL physical transport (SPEC 0011 hardware session), unlike
   * reconnect()/reconnectById() which are pure bookkeeping (SPEC 0005 — see
   * Device entity docstring). Takes the connector as a parameter rather than
   * a constructor dependency so existing bookkeeping-only call sites/tests
   * are unaffected. Disconnects first if the connector is mid-session with a
   * different device, so re-pointing it at a new address is clean.
   */
  async connectTransport(id: string, connector: IDeviceConnector): Promise<DeviceDTO> {
    const device = await this.requireDevice(id);
    if (connector.isConnected()) {
      await connector.disconnect();
    }
    await connector.connect(device.address.value);
    return this.markConnectedAndSave(device);
  }

  private async requireDevice(id: string): Promise<Device> {
    if (typeof id !== 'string' || id.length === 0) {
      throw new InvalidDevicePayloadError('id is required');
    }
    const device = await this.repository.findById(id);
    if (!device) {
      throw new DeviceNotFoundError(id);
    }
    return device;
  }

  private parseUpdatePayload(input: unknown): UpdateDeviceInput {
    const result = updateDeviceSchema.safeParse(input);
    if (!result.success) {
      const message = result.error.issues.map((issue) => issue.message).join('; ');
      throw new InvalidDevicePayloadError(message);
    }
    return result.data;
  }

  private async markConnectedAndSave(device: Device): Promise<DeviceDTO> {
    device.markConnected();
    const saved = await this.repository.save(device);
    return DeviceService.toDTO(saved);
  }

  private parsePayload(input: unknown): CreateDeviceInput {
    const result = createDeviceSchema.safeParse(input);
    if (!result.success) {
      const message = result.error.issues.map((issue) => issue.message).join('; ');
      throw new InvalidDevicePayloadError(message);
    }
    return result.data;
  }

  private parseAddress(rawAddress: string): BLEAddress {
    try {
      return BLEAddress.create(rawAddress);
    } catch (error) {
      if (error instanceof InvalidBLEAddressError) {
        throw new InvalidDevicePayloadError(error.message);
      }
      throw error;
    }
  }

  private static toDTO(device: Device): DeviceDTO {
    return {
      id: device.id,
      address: device.address.value,
      name: device.name,
      status: device.status,
      lastConnected: device.lastConnected?.toISOString() ?? null,
      isFavorite: device.isFavorite
    };
  }
}
