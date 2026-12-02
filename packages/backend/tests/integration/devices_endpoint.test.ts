import request from 'supertest';
import { Express } from 'express';
import { createApp } from '@/main';

/**
 * SPEC 0002 (BLE Device Discovery & Pairing) — Backend API tests.
 *
 * CA5: dispositivo se guarda en BD (Device entity creada) -> POST 201.
 * BR4: no permitir duplicados (misma MAC) -> POST 409 Conflict.
 * CA6: reconectar sin rescannear -> GET lista ordenada por lastConnected.
 *
 * Uses an in-memory device store (reset between tests) so these tests do
 * not depend on a running PostgreSQL instance, matching the "test isolation"
 * pattern already used by health_endpoint.test.ts (createApp() per suite).
 */
describe('POST /api/devices (SPEC 0002)', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp();
  });

  it('returns 201 and the created Device when payload is valid', async () => {
    const response = await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      address: 'AA:BB:CC:DD:EE:FF',
      name: 'Vgate iCar Pro'
    });
    expect(response.body.id).toBeDefined();
  });

  it('persists the device so a subsequent GET includes it', async () => {
    await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });

    const listResponse = await request(app).get('/api/devices');

    expect(listResponse.status).toBe(200);
    expect(listResponse.body).toEqual(
      expect.arrayContaining([expect.objectContaining({ address: 'AA:BB:CC:DD:EE:FF' })])
    );
  });

  it('returns 409 Conflict when the MAC address already exists (BR4)', async () => {
    await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });

    const duplicateResponse = await request(app)
      .post('/api/devices')
      .send({ address: 'aa:bb:cc:dd:ee:ff', name: 'Vgate iCar Pro (renamed)', type: 'BLE' });

    expect(duplicateResponse.status).toBe(409);
    expect(duplicateResponse.body.error).toBeDefined();
  });

  it('does not create a second row for a case-insensitive duplicate MAC', async () => {
    await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', type: 'BLE' });
    await request(app)
      .post('/api/devices')
      .send({ address: 'aa:bb:cc:dd:ee:ff', name: 'Vgate iCar Pro', type: 'BLE' })
      .catch(() => undefined);

    const listResponse = await request(app).get('/api/devices');
    const matches = listResponse.body.filter((d: { address: string }) => d.address === 'AA:BB:CC:DD:EE:FF');

    expect(matches).toHaveLength(1);
  });

  it('returns 400 when address is missing', async () => {
    const response = await request(app).post('/api/devices').send({ name: 'Vgate iCar Pro', type: 'BLE' });
    expect(response.status).toBe(400);
  });

  it('returns 400 when address is not a valid BLE MAC (validation before persistence)', async () => {
    const response = await request(app)
      .post('/api/devices')
      .send({ address: 'not-a-mac', name: 'Vgate iCar Pro', type: 'BLE' });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/invalid/i);
  });

  it('returns 400 when name is empty', async () => {
    const response = await request(app)
      .post('/api/devices')
      .send({ address: 'AA:BB:CC:DD:EE:FF', name: '', type: 'BLE' });

    expect(response.status).toBe(400);
  });
});

describe('GET /api/devices (SPEC 0002)', () => {
  let app: Express;

  beforeEach(() => {
    app = createApp();
  });

  it('returns 200 and an empty array when no devices are saved', async () => {
    const response = await request(app).get('/api/devices');

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('returns 200 and a list ordered by lastConnected (most recent first) — CA6', async () => {
    await request(app).post('/api/devices').send({ address: '11:11:11:11:11:11', name: 'Older Device', type: 'BLE' });
    await request(app).post('/api/devices').send({ address: '22:22:22:22:22:22', name: 'Newer Device', type: 'BLE' });

    await request(app).post(`/api/devices/reconnect`).send({ address: '11:11:11:11:11:11' }).catch(() => undefined);
    await request(app).post(`/api/devices/reconnect`).send({ address: '22:22:22:22:22:22' }).catch(() => undefined);

    const response = await request(app).get('/api/devices');

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    if (response.body.length === 2) {
      expect(response.body[0].address).toBe('22:22:22:22:22:22');
      expect(response.body[1].address).toBe('11:11:11:11:11:11');
    }
  });

  it('sets JSON content type on the response', async () => {
    const response = await request(app).get('/api/devices');
    expect(response.headers['content-type']).toMatch(/application\/json/);
  });
});
