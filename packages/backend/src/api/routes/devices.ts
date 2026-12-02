import { Router, Request, Response, NextFunction } from 'express';
import { DeviceService } from '@/application/services/device_service';
import { InMemoryDeviceRepository } from '@/infrastructure/repositories/in_memory_device_repository';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
// Undecorated module: safe to import from di_container (needs the container
// itself, only for the new /connect-transport route below); the default
// DeviceService stays on its own InMemoryDeviceRepository, untouched by the
// container, so every other route here keeps its existing hardware-free
// behavior (SPEC 0005 bookkeeping tests rely on this).
import { container, TYPES } from '@/di_container';

/**
 * Builds the /api/devices router. Accepts an injected DeviceService so the
 * route stays a thin HTTP adapter over the application layer (SRP), same
 * pattern as createHealthRouter().
 */
export function createDevicesRouter(
  deviceService: DeviceService = new DeviceService(new InMemoryDeviceRepository())
): Router {
  const router = Router();

  router.post('/api/devices', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = await deviceService.createDevice(req.body);
      res.status(201).json(device);
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/devices', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const devices = await deviceService.getDevices();
      res.status(200).json(devices);
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/devices/reconnect', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = await deviceService.reconnect(req.body?.address);
      res.status(200).json(device);
    } catch (error) {
      next(error);
    }
  });

  router.get('/api/devices/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = await deviceService.getDevice(req.params.id);
      res.status(200).json(device);
    } catch (error) {
      next(error);
    }
  });

  router.put('/api/devices/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = await deviceService.updateDevice(req.params.id, req.body);
      res.status(200).json(device);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/api/devices/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      await deviceService.deleteDevice(req.params.id);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  router.post('/api/devices/:id/reconnect', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const device = await deviceService.reconnectById(req.params.id);
      res.status(200).json(device);
    } catch (error) {
      next(error);
    }
  });

  // Drives the REAL transport (SPEC 0011 hardware session) — distinct from
  // /reconnect above, which stays pure bookkeeping so existing tests are
  // unaffected. Resolves the DI container's singleton IDeviceConnector at
  // request time (not as a route-level default) so this route always sees
  // whatever DEVICE_CONNECTOR is configured for the running process.
  router.post('/api/devices/:id/connect-transport', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const connector = container.get<IDeviceConnector>(TYPES.DeviceConnector);
      const device = await deviceService.connectTransport(req.params.id, connector);
      res.status(200).json(device);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
