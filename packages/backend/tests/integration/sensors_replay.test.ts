import express, { Express } from 'express';
import request from 'supertest';
import { createSensorsRouter } from '@/api/routes/sensors';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';
import { SensorReadingService } from '@/application/services/sensor_reading_service';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';
import { ReplayDeviceConnector } from '@/infrastructure/replay_device_connector';

/**
 * Integration test for the replay harness (SPEC 0010): the full
 * HTTP → UDS → ODX pipeline runs end-to-end against the scripted connector
 * (no hardware), so a reading returns a real, in-range value instead of 503.
 */
function buildReplayApp(connector = new ReplayDeviceConnector()): Express {
  const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()), {
    timeoutMs: 20,
    maxAttempts: 2,
    retryDelayMs: 5
  });
  const service = new SensorReadingService(handler, new ODXTranslator(loadOdxFormulas()));
  const app = express();
  app.use(express.json());
  app.use(createSensorsRouter(service));
  app.use(errorHandlerMiddleware);
  return app;
}

describe('GET /api/sensors/:id/readings with replay connector (SPEC 0010)', () => {
  it('CA1/CA2: returns 200 with a plausible in-range value (no 503)', async () => {
    const response = await request(buildReplayApp()).get('/api/sensors/IDE00193/readings');

    expect(response.status).toBe(200);
    expect(response.body.did).toBe('IDE00193');
    expect(response.body.value).toBe(12); // raw 0x18=24, LINEAR scale 0.5
    expect(response.body.unit).toBe('bar');
    expect(response.body.withinRange).toBe(true);
  });

  it('CA3: an unseeded DID surfaces the UDS negative response as 502', async () => {
    // IDE00201 is seeded; use a codec-mapped DID with no seed by swapping seed.
    const emptySeed = new Map();
    const response = await request(buildReplayApp(new ReplayDeviceConnector(emptySeed))).get(
      '/api/sensors/IDE00193/readings'
    );

    expect(response.status).toBe(502);
    expect(response.body.error).toBe('Request Out Of Range');
  });
});
