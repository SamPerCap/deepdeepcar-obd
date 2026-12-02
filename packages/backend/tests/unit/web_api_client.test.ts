import {
  ApiError,
  listDevices,
  createDevice,
  getDevice,
  deleteDevice,
  reconnectDevice,
  reconnectAll,
  setFavorite,
  startDiscovery,
  getDiscoveryStatus,
} from '../../public/js/api_client.js';

const ok = (status: number, body: unknown) =>
  ({ ok: status < 400, status, json: async () => body }) as unknown as Response;

describe('api_client.js (SPEC 0013, CA1, CA5)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    // @ts-expect-error cleanup injected global
    delete global.fetch;
  });

  it('listDevices() resolves the array and calls fetch with the right URL', async () => {
    const devices = [
      { id: 'd1', address: 'AA:BB', name: 'Vgate', status: 'connected', lastConnected: null, isFavorite: false },
    ];
    global.fetch = jest.fn().mockResolvedValue(ok(200, devices)) as unknown as typeof fetch;

    await expect(listDevices()).resolves.toEqual(devices);
    expect(global.fetch).toHaveBeenCalledWith('/api/devices', expect.any(Object));
  });

  it('createDevice(payload) posts JSON body with Content-Type header and resolves the created DTO', async () => {
    const payload = { address: 'AA', name: 'X', type: 'BLE' };
    const created = { id: 'd2', address: 'AA', name: 'X', status: 'disconnected', lastConnected: null, isFavorite: false };
    global.fetch = jest.fn().mockResolvedValue(ok(201, created)) as unknown as typeof fetch;

    await expect(createDevice(payload)).resolves.toEqual(created);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/devices',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(payload),
        headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
      })
    );
  });

  it('reconnectDevice(id) posts to /api/devices/:id/reconnect', async () => {
    const dto = { id: 'd1', address: 'AA:BB', name: 'Vgate', status: 'connected', lastConnected: null, isFavorite: false };
    global.fetch = jest.fn().mockResolvedValue(ok(200, dto)) as unknown as typeof fetch;

    await expect(reconnectDevice('d1')).resolves.toEqual(dto);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/devices/d1/reconnect',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('reconnectAll() posts to /api/devices/reconnect with NO body', async () => {
    const dto = { id: 'd1', address: 'AA:BB', name: 'Vgate', status: 'connected', lastConnected: null, isFavorite: false };
    global.fetch = jest.fn().mockResolvedValue(ok(200, dto)) as unknown as typeof fetch;

    await expect(reconnectAll()).resolves.toEqual(dto);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/devices/reconnect',
      expect.objectContaining({ method: 'POST' })
    );
    const [, opts] = (global.fetch as jest.Mock).mock.calls[0];
    expect(opts).not.toHaveProperty('body');
  });

  it('deleteDevice(id) deletes and resolves undefined WITHOUT calling res.json() (204 safety)', async () => {
    const throwingJsonResponse = {
      ok: true,
      status: 204,
      json: async () => {
        throw new Error('no body');
      },
    } as unknown as Response;
    global.fetch = jest.fn().mockResolvedValue(throwingJsonResponse) as unknown as typeof fetch;

    await expect(deleteDevice('d1')).resolves.toBeUndefined();
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/devices/d1',
      expect.objectContaining({ method: 'DELETE' })
    );
  });

  it('setFavorite(id, isFavorite) PUTs { isFavorite } to /api/devices/:id', async () => {
    const dto = { id: 'd1', address: 'AA:BB', name: 'Vgate', status: 'connected', lastConnected: null, isFavorite: true };
    global.fetch = jest.fn().mockResolvedValue(ok(200, dto)) as unknown as typeof fetch;

    await expect(setFavorite('d1', true)).resolves.toEqual(dto);
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/devices/d1',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ isFavorite: true }),
      })
    );
  });

  it('throws ApiError with the body\'s `error` field on >=400 responses (matches errorHandlerMiddleware\'s { error } shape)', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok(404, { error: 'not found' })) as unknown as typeof fetch;

    await expect(getDevice('nope')).rejects.toBeInstanceOf(ApiError);

    global.fetch = jest.fn().mockResolvedValue(ok(404, { error: 'not found' })) as unknown as typeof fetch;
    try {
      await getDevice('nope');
      fail('expected getDevice to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as InstanceType<typeof ApiError>;
      expect(apiErr.status).toBe(404);
      expect(apiErr.name).toBe('ApiError');
      expect(apiErr.message).toBe('not found');
      expect(apiErr.body).toEqual({ error: 'not found' });
    }
  });

  it('falls back to `HTTP <status>` message when body has no error field', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok(500, {})) as unknown as typeof fetch;

    try {
      await getDevice('whatever');
      fail('expected getDevice to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as InstanceType<typeof ApiError>;
      expect(apiErr.status).toBe(500);
      expect(apiErr.message).toBe('HTTP 500');
    }
  });

  it('wraps network failures in ApiError with status 0 (CA5)', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('failed to fetch')) as unknown as typeof fetch;

    await expect(listDevices()).rejects.toBeInstanceOf(ApiError);

    global.fetch = jest.fn().mockRejectedValue(new TypeError('failed to fetch')) as unknown as typeof fetch;
    try {
      await listDevices();
      fail('expected listDevices to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as InstanceType<typeof ApiError>;
      expect(apiErr.status).toBe(0);
    }
  });
});

describe('api_client.js discovery endpoints (SPEC 0021 §4)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    // @ts-expect-error cleanup injected global
    delete global.fetch;
  });

  it('startDiscovery() POSTs to /api/discovery/start and resolves { runId }', async () => {
    global.fetch = jest.fn().mockResolvedValue(ok(202, { runId: 'run-1' })) as unknown as typeof fetch;

    await expect(startDiscovery()).resolves.toEqual({ runId: 'run-1' });
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/discovery/start',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('startDiscovery() rejects with ApiError(status 409) when a scan is already running', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(ok(409, { error: 'discovery already running' })) as unknown as typeof fetch;

    await expect(startDiscovery()).rejects.toBeInstanceOf(ApiError);

    global.fetch = jest
      .fn()
      .mockResolvedValue(ok(409, { error: 'discovery already running' })) as unknown as typeof fetch;
    try {
      await startDiscovery();
      fail('expected startDiscovery to reject');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiErr = err as InstanceType<typeof ApiError>;
      expect(apiErr.status).toBe(409);
      expect(apiErr.message).toBe('discovery already running');
    }
  });

  it('getDiscoveryStatus() GETs /api/discovery/status and resolves the snapshot as-is', async () => {
    const snapshot = { running: false, scanned: 0, total: 0, found: 0, report: null, error: null };
    global.fetch = jest.fn().mockResolvedValue(ok(200, snapshot)) as unknown as typeof fetch;

    await expect(getDiscoveryStatus()).resolves.toEqual(snapshot);
    expect(global.fetch).toHaveBeenCalledWith('/api/discovery/status', expect.any(Object));
  });

  it('getDiscoveryStatus() resolves a running snapshot with progress fields untouched', async () => {
    const snapshot = { running: true, scanned: 128, total: 256, found: 2, report: null, error: null };
    global.fetch = jest.fn().mockResolvedValue(ok(200, snapshot)) as unknown as typeof fetch;

    await expect(getDiscoveryStatus()).resolves.toEqual(snapshot);
  });
});
