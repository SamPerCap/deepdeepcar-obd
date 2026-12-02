import express, { Express } from 'express';
import request from 'supertest';
import { createSensorsRouter } from '@/api/routes/sensors';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';
import { SensorReadingService } from '@/application/services/sensor_reading_service';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { UDS_RESPONSES } from '../mocks/ble_responses';

/**
 * Integration tests for GET /api/sensors/:id/readings (SPEC 0003).
 * Builds a real SensorReadingService -> UDSHandler stack with a mocked
 * IDeviceConnector (same mock pattern as uds_handler.test.ts), mounted
 * behind the real errorHandlerMiddleware, matching the pattern used by
 * devices_endpoint.test.ts / error_handler_middleware.test.ts.
 */
function buildMockConnector(): { send: jest.Mock; connector: IDeviceConnector } {
  const send = jest.fn();
  const connector = { connect: jest.fn(), disconnect: jest.fn(), isConnected: jest.fn(), send } as unknown as IDeviceConnector;
  return { send, connector };
}

function buildApp(sensorReadingService: SensorReadingService): Express {
  const app = express();
  app.use(express.json());
  app.use(createSensorsRouter(sensorReadingService));
  app.use(errorHandlerMiddleware);
  return app;
}

function buildService(connector: IDeviceConnector, options?: Partial<{ timeoutMs: number; maxAttempts: number; retryDelayMs: number }>): SensorReadingService {
  const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()), {
    timeoutMs: 20,
    maxAttempts: 2,
    retryDelayMs: 5,
    ...options
  });
  const parser = new ODXTranslator(loadOdxFormulas());
  return new SensorReadingService(handler, parser);
}

describe('GET /api/sensors/:id/readings (SPEC 0003 integration)', () => {
  it('CA1-6: OPEN -> IDE00193 -> CLOSE sequence returns 200 with the sensor DTO', async () => {
    const { send, connector } = buildMockConnector();
    send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
    send.mockResolvedValueOnce(UDS_RESPONSES.IDE00193_RESPONSE);
    send.mockResolvedValueOnce(UDS_RESPONSES.CLOSE_SESSION);
    const app = buildApp(buildService(connector));

    const response = await request(app).get('/api/sensors/IDE00193/readings');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      did: 'IDE00193',
      value: 12,
      unit: 'bar',
      withinRange: true,
      range: [5, 16]
    });
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('returns 400 with a JSON error body for an invalid DID', async () => {
    const { connector } = buildMockConnector();
    const app = buildApp(buildService(connector));

    const response = await request(app).get('/api/sensors/BADID/readings');

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty('error');
  });

  it('CA4: returns 502 with error "Request Out Of Range" when the ECU responds with NRC 0x31', async () => {
    const { send, connector } = buildMockConnector();
    send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
    send.mockResolvedValueOnce(UDS_RESPONSES.ERROR_OUT_OF_RANGE);
    send.mockResolvedValueOnce(UDS_RESPONSES.CLOSE_SESSION);
    const app = buildApp(buildService(connector));

    const response = await request(app).get('/api/sensors/IDE00193/readings');

    expect(response.status).toBe(502);
    expect(response.body).toEqual({ error: 'Request Out Of Range' });
  });

  it('CA3: timeout in openSession -> 504, and readDataByIdentifier is never attempted', async () => {
    const { send, connector } = buildMockConnector();
    send.mockReturnValue(new Promise<Buffer>(() => {})); // never resolves -> every send times out
    const app = buildApp(buildService(connector));

    const response = await request(app).get('/api/sensors/IDE00193/readings');

    expect(response.status).toBe(504);
    // 2 calls = maxAttempts for the openSession retry loop; none of them are a 0x22 read request
    for (const call of send.mock.calls) {
      expect(call[0][0]).not.toBe(0x22);
    }
  });
});
