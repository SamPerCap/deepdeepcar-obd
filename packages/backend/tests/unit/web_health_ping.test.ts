import { pingHealth } from '../../public/js/health.js';

describe('health.js pingHealth (SPEC 0012, CA3)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    // @ts-expect-error cleanup injected global
    delete global.fetch;
  });
  it('returns "connected" for 200 {status:"ok"}', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) }) as unknown as typeof fetch;
    await expect(pingHealth()).resolves.toBe('connected');
    expect(global.fetch).toHaveBeenCalledWith('/health', expect.any(Object));
  });
  it('returns "disconnected" when fetch rejects', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;
    await expect(pingHealth()).resolves.toBe('disconnected');
  });
  it('returns "disconnected" on non-200 response', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, json: async () => ({}) }) as unknown as typeof fetch;
    await expect(pingHealth()).resolves.toBe('disconnected');
  });
  it('returns "disconnected" on timeout/abort', async () => {
    global.fetch = jest.fn().mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' })) as unknown as typeof fetch;
    await expect(pingHealth(10)).resolves.toBe('disconnected');
  });
});
