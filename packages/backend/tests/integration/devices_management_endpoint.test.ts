import request from 'supertest';
import { Express } from 'express';
import { createApp } from '@/main';

/**
 * SPEC 0005 (Device Management API & Persistence) — CRUD-by-:id delta on top
 * of SPEC 0002. Each test seeds a device via POST /api/devices to capture a
 * real id, then exercises the by-id surface against the same `app` instance
 * (createApp() has no shared store across instances — D0 in the design doc —
 * so a fresh app per test via beforeEach gives isolation).
 */
describe('Device Management API by :id (SPEC 0005)', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp();
  });

  const seedDevice = async (address = 'AA:BB:CC:DD:EE:FF', name = 'Vgate iCar Pro') => {
    const response = await request(app).post('/api/devices').send({ address, name, type: 'BLE' });
    return response.body.id as string;
  };

  describe('GET /api/devices/:id', () => {
    it('CA1: existing id → 200 with the DeviceDTO', async () => {
      const id = await seedDevice();

      const response = await request(app).get(`/api/devices/${id}`);

      expect(response.status).toBe(200);
      expect(response.body.id).toBe(id);
      expect(response.body.isFavorite).toBe(false);
    });

    it('CA2: non-existent id → 404 with an error body', async () => {
      const response = await request(app).get('/api/devices/does-not-exist');

      expect(response.status).toBe(404);
      expect(response.body.error).toBeDefined();
    });
  });

  describe('PUT /api/devices/:id', () => {
    it('CA3: updates name → 200, body.name reflects the new value', async () => {
      const id = await seedDevice();

      const response = await request(app).put(`/api/devices/${id}`).send({ name: 'Nuevo' });

      expect(response.status).toBe(200);
      expect(response.body.name).toBe('Nuevo');
    });

    it('CA4: updates isFavorite → 200, body.isFavorite reflects the new value', async () => {
      const id = await seedDevice();

      const response = await request(app).put(`/api/devices/${id}`).send({ isFavorite: true });

      expect(response.status).toBe(200);
      expect(response.body.isFavorite).toBe(true);
    });

    it('CA5: empty name → 400 with an error body', async () => {
      const id = await seedDevice();

      const response = await request(app).put(`/api/devices/${id}`).send({ name: '' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBeDefined();
    });

    it('CA5: non-boolean isFavorite → 400', async () => {
      const id = await seedDevice();

      const response = await request(app).put(`/api/devices/${id}`).send({ isFavorite: 'nope' });

      expect(response.status).toBe(400);
      expect(response.body.error).toBeDefined();
    });

    it('D9: empty body {} → 200 no-op, name unchanged', async () => {
      const id = await seedDevice('AA:BB:CC:DD:EE:FF', 'Vgate iCar Pro');

      const response = await request(app).put(`/api/devices/${id}`).send({});

      expect(response.status).toBe(200);
      expect(response.body.name).toBe('Vgate iCar Pro');
    });
  });

  describe('DELETE /api/devices/:id', () => {
    it('CA6: existing id → 204 with empty body, subsequent GET → 404', async () => {
      const id = await seedDevice();

      const deleteResponse = await request(app).delete(`/api/devices/${id}`);

      expect(deleteResponse.status).toBe(204);
      expect(deleteResponse.body).toEqual({});

      const getResponse = await request(app).get(`/api/devices/${id}`);
      expect(getResponse.status).toBe(404);
    });

    it('CA7: non-existent id → 404', async () => {
      const response = await request(app).delete('/api/devices/ghost');

      expect(response.status).toBe(404);
      expect(response.body.error).toBeDefined();
    });
  });

  describe('POST /api/devices/:id/reconnect', () => {
    it("CA8: existing id → 200, status 'connected', lastConnected not null", async () => {
      const id = await seedDevice();

      const response = await request(app).post(`/api/devices/${id}/reconnect`);

      expect(response.status).toBe(200);
      expect(response.body.status).toBe('connected');
      expect(response.body.lastConnected).not.toBeNull();
    });

    it('CA8: non-existent id → 404', async () => {
      const response = await request(app).post('/api/devices/does-not-exist/reconnect');

      expect(response.status).toBe(404);
      expect(response.body.error).toBeDefined();
    });
  });
});
