import request from 'supertest';
import { createApp } from '@/main';

describe('GET /health (Express integration)', () => {
  const app = createApp();

  it('responds with 200 and {status: "ok"}', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('responds with JSON content type', async () => {
    const response = await request(app).get('/health');
    expect(response.headers['content-type']).toMatch(/application\/json/);
  });

  it('responds in under 50ms (NFR: Performance)', async () => {
    const start = Date.now();
    await request(app).get('/health');
    expect(Date.now() - start).toBeLessThan(50);
  });

  it('rejects unsupported methods on /health', async () => {
    const response = await request(app).post('/health');
    expect(response.status).toBe(404);
  });
});

describe('Unknown routes', () => {
  const app = createApp();

  it('returns 404 for an unregistered route', async () => {
    const response = await request(app).get('/this-route-does-not-exist');
    expect(response.status).toBe(404);
  });
});
