import request from 'supertest';
import { createApp } from '@/main';

describe('Web shell static serving (SPEC 0012)', () => {
  const app = createApp();
  it('GET / serves index.html as HTML 200 (CA1)', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('DeepDeepCar');
    expect(res.text).toContain('connection-status');
  });
  it('GET /health still returns {status:"ok"} (no shadowing) (CA2)', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
  it('GET /api/devices still returns 200 array (no shadowing) (CA2)', async () => {
    const res = await request(app).get('/api/devices');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });
  it('serves static asset /js/health.js as JavaScript', async () => {
    const res = await request(app).get('/js/health.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/javascript/);
  });
  it('GET /img/vehicles/seat-ibiza-6f-wireframe.png serves the hero wireframe as PNG (SPEC 0023, CA1)', async () => {
    const res = await request(app).get('/img/vehicles/seat-ibiza-6f-wireframe.png');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/png/);
  });
});
