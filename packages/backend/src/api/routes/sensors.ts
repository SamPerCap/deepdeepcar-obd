import { Router, Request, Response, NextFunction } from 'express';
import { SensorReadingService } from '@/application/services/sensor_reading_service';
// Undecorated module: safe to import from di_container (needs the container
// itself); @injectable classes import TYPES from di_types to avoid the cycle.
import { container, TYPES } from '@/di_container';

/**
 * Builds the /api/sensors router. Accepts an injected SensorReadingService
 * (default resolved from the DI container) — thin HTTP adapter (SRP),
 * same factory pattern as createDevicesRouter().
 */
export function createSensorsRouter(
  sensorReadingService: SensorReadingService = container.get<SensorReadingService>(
    TYPES.SensorReadingService
  )
): Router {
  const router = Router();

  router.get(
    '/api/sensors/:id/readings',
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const reading = await sensorReadingService.readSensor(req.params.id);
        res.status(200).json(reading);
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
