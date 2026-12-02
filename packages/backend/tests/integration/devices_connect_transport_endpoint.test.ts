import express, { Express } from 'express';
import request from 'supertest';
import { createDevicesRouter } from '@/api/routes/devices';
import { errorHandlerMiddleware } from '@/api/middleware/error_handler';
import { container, TYPES } from '@/di_container';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { ConnectionError } from '@/core/exceptions/connection_error';

/**
 * POST /api/devices/:id/connect-transport (SPEC 0011, hardware session).
 *
 * Rebinds TYPES.DeviceConnector to a plain mock BEFORE building the app, so
 * this route (the one place that calls .connect() on the container's real
 * connector) never touches the real noble-backed Elm327DeviceConnector here
 * — that would attempt a real 10s BLE scan in the test process. The real
 * transport is exercised in tests/unit/noble_ble_byte_pipe.test.ts and
 * manually via packages/backend/scripts/probe_vgate.ts.
 */
describe('POST /api/devices/:id/connect-transport (SPEC 0011)', () => {
  let fakeConnector: jest.Mocked<IDeviceConnector>;

  beforeEach(() => {
    fakeConnector = {
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
      isConnected: jest.fn().mockReturnValue(false),
      send: jest.fn()
    };
    container.rebind<IDeviceConnector>(TYPES.DeviceConnector).toConstantValue(fakeConnector);
  });

  function buildApp(): Express {
    const app = express();
    app.use(express.json());
    app.use(createDevicesRouter());
    app.use(errorHandlerMiddleware);
    return app;
  }

  async function seedDevice(app: Express): Promise<string> {
    const response = await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });
    return response.body.id;
  }

  it('returns 200 with the device marked connected, having called the real connector', async () => {
    const app = buildApp();
    const id = await seedDevice(app);

    const response = await request(app).post(`/api/devices/${id}/connect-transport`);

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('connected');
    expect(fakeConnector.connect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
  });

  it('surfaces a real ConnectionError (e.g. scan timeout) as 503', async () => {
    fakeConnector.connect.mockRejectedValue(new ConnectionError('No se encontró el dispositivo BLE.'));
    const app = buildApp();
    const id = await seedDevice(app);

    const response = await request(app).post(`/api/devices/${id}/connect-transport`);

    expect(response.status).toBe(503);
  });

  it('returns 404 for an unknown device id without calling the connector', async () => {
    const app = buildApp();

    const response = await request(app).post('/api/devices/does-not-exist/connect-transport');

    expect(response.status).toBe(404);
    expect(fakeConnector.connect).not.toHaveBeenCalled();
  });
});
