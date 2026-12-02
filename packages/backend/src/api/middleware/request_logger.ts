import { Request, Response, NextFunction } from 'express';
import { logger } from '@/config';

/**
 * Logs every incoming request (method + path) for audit/traceability,
 * including requests to unknown routes.
 */
export function requestLoggerMiddleware(req: Request, _res: Response, next: NextFunction): void {
  logger.info(`${req.method} ${req.path}`);
  next();
}
