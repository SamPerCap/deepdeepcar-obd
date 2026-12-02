import 'reflect-metadata';
import os from 'os';
import path from 'path';
import express, { Express } from 'express';
import { getAccessUrls } from '@/infrastructure/network_interfaces';
import { createHealthRouter } from '@/api/routes/health';
import { createDevicesRouter } from '@/api/routes/devices';
import { createSensorsRouter } from '@/api/routes/sensors';
import { createDiscoveryRouter } from '@/api/routes/discovery';
import { requestLoggerMiddleware } from '@/api/middleware/request_logger';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';
import { config, logger } from '@/config';

const publicDir = path.resolve(__dirname, '..', 'public');

/**
 * Express application factory. Kept side-effect free (no listen()) so
 * tests can build isolated app instances with supertest. Each call gets a
 * fresh in-memory device store (createDevicesRouter's default repository),
 * which is what gives the SPEC 0002 integration tests test isolation.
 */
export function createApp(): Express {
  const app = express();

  app.use(express.json());
  app.use(requestLoggerMiddleware);

  app.use(express.static(publicDir)); // serves public/index.html at GET /

  app.use(createHealthRouter());
  app.use(createDevicesRouter());
  app.use(createSensorsRouter());
  app.use(createDiscoveryRouter());

  app.use(errorHandlerMiddleware);

  return app;
}

/* istanbul ignore if -- entrypoint guard, not exercised in unit tests */
if (require.main === module) {
  const app = createApp();
  app.listen(config.port, () => {
    logger.info(`Coche backend listening on port ${config.port}`);
    logger.info('Accessible on this network at:');
    for (const url of getAccessUrls(os.networkInterfaces(), config.port)) {
      logger.info(`  ${url}`);
    }
  });
}
