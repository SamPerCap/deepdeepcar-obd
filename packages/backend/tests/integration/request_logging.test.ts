import request from 'supertest';
import { createApp } from '@/main';
import { logger } from '@/config';

describe('Request/response logging (Express integration)', () => {
  it('logs an info entry for each incoming request', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const app = createApp();

    await request(app).get('/health');

    expect(infoSpy).toHaveBeenCalled();
    const loggedCallArgs = infoSpy.mock.calls.map((call) => JSON.stringify(call));
    expect(loggedCallArgs.some((entry) => entry.includes('/health'))).toBe(true);

    infoSpy.mockRestore();
  });

  it('logs requests to unknown routes as well (for audit/traceability)', async () => {
    const infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    const app = createApp();

    await request(app).get('/unknown-route');

    expect(infoSpy).toHaveBeenCalled();
    infoSpy.mockRestore();
  });
});
