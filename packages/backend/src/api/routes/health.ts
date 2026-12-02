import { Router, Request, Response, NextFunction } from 'express';
import { HealthCheckService } from '@/application/services/health_check_service';

/**
 * Builds the /health router. Accepts an injected HealthCheckService so the
 * route stays a thin HTTP adapter over the application layer (SRP).
 */
export function createHealthRouter(healthCheckService: HealthCheckService = new HealthCheckService()): Router {
  const router = Router();

  router.get('/health', async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await healthCheckService.check();
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
