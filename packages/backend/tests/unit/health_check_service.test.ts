import { HealthCheckService } from '@/application/services/health_check_service';

describe('HealthCheckService', () => {
  let service: HealthCheckService;

  beforeEach(() => {
    service = new HealthCheckService();
  });

  it('check() resolves without throwing', async () => {
    await expect(service.check()).resolves.not.toThrow();
  });

  it('check() returns a status object with "ok"', async () => {
    const result = await service.check();
    expect(result).toEqual({ status: 'ok' });
  });

  it('check() resolves in under 50ms (NFR: Performance)', async () => {
    const start = Date.now();
    await service.check();
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(50);
  });

  it('check() is idempotent across repeated calls', async () => {
    const first = await service.check();
    const second = await service.check();
    expect(first).toEqual(second);
  });
});
