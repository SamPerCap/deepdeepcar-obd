/**
 * HTTP transport for the Coche devices API. Vanilla ESM, zero deps.
 * Every failure path throws an {@link ApiError}; render/view logic lives elsewhere.
 */

/** Request timeout before the AbortController fires. */
const DEFAULT_TIMEOUT_MS = 10000;

/**
 * @typedef {Object} DeviceDTO
 * @property {string} id
 * @property {string} address
 * @property {string} name
 * @property {'connected'|'disconnected'} status
 * @property {string|null} lastConnected  - ISO8601 or null
 * @property {boolean} isFavorite
 */

/**
 * @typedef {Object} CreateDeviceRequestDTO
 * @property {string} address
 * @property {string} name
 * @property {'BLE'|'Serial'|'WiFi'} type
 */

export class ApiError extends Error {
  /**
   * @param {number} status  - HTTP status code that triggered the error (>=400), or 0 for network/transport failure.
   * @param {string} message - Human-readable message.
   * @param {unknown} [body] - Parsed response body when available (may be undefined).
   */
  constructor(status, message, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Central transport helper. Applies a timeout, throws {@link ApiError} on any
 * failure, and returns undefined for 204/empty responses (never calls json()).
 * @param {string} url
 * @param {RequestInit & {timeoutMs?: number}} [options] - timeoutMs overrides
 *   DEFAULT_TIMEOUT_MS for calls expected to take longer (e.g. a real BLE
 *   scan/connect), and is stripped before being passed to fetch().
 * @returns {Promise<any>} Parsed JSON body, or undefined for 204 responses.
 */
async function request(url, options) {
  const { timeoutMs, ...fetchOptions } = options || {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || DEFAULT_TIMEOUT_MS);
  const init = { ...fetchOptions, signal: controller.signal };
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    throw new ApiError(0, (e && e.message) || 'Network error', undefined);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => undefined);
    // errorHandlerMiddleware (server) responds with { error: message }, not
    // { message } — see tests/integration/error_handler_middleware.test.ts.
    const message =
      body && typeof body.error === 'string' && body.error.length > 0
        ? body.error
        : `HTTP ${res.status}`;
    throw new ApiError(res.status, message, body);
  }
  if (res.status === 204) return undefined;
  return await res.json();
}

/**
 * GET /api/devices → 200 DeviceDTO[]
 * @returns {Promise<DeviceDTO[]>}
 */
export function listDevices() {
  return request('/api/devices');
}

/**
 * POST /api/devices  body: CreateDeviceRequestDTO → 201 DeviceDTO
 * @param {CreateDeviceRequestDTO} payload - { address, name, type }
 * @returns {Promise<DeviceDTO>}
 */
export function createDevice(payload) {
  return request('/api/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/**
 * GET /api/devices/:id → 200 DeviceDTO (404 → ApiError)
 * @param {string} id
 * @returns {Promise<DeviceDTO>}
 */
export function getDevice(id) {
  return request(`/api/devices/${encodeURIComponent(id)}`);
}

/**
 * PUT /api/devices/:id  body: partial device patch → 200 DeviceDTO
 * @param {string} id
 * @param {Partial<DeviceDTO>} patch
 * @returns {Promise<DeviceDTO>}
 */
export function updateDevice(id, patch) {
  return request(`/api/devices/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

/**
 * DELETE /api/devices/:id → 204 (empty body)
 * @param {string} id
 * @returns {Promise<void>} resolves undefined on success.
 */
export function deleteDevice(id) {
  return request(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/**
 * POST /api/devices/:id/reconnect → 200 DeviceDTO (status:'connected')
 * @param {string} id
 * @returns {Promise<DeviceDTO>}
 */
export function reconnectDevice(id) {
  return request(`/api/devices/${encodeURIComponent(id)}/reconnect`, { method: 'POST' });
}

/**
 * POST /api/devices/:id/connect-transport → 200 DeviceDTO.
 * Drives the REAL BLE transport (scan + connect + ELM327 init) — distinct
 * from reconnectDevice() above, which is pure bookkeeping. Can legitimately
 * take close to the BLE scan timeout, so it gets a longer request timeout.
 * 503 (device not found via scan / ELM327 error) throws ApiError.
 * @param {string} id
 * @returns {Promise<DeviceDTO>}
 */
export function connectDeviceTransport(id) {
  return request(`/api/devices/${encodeURIComponent(id)}/connect-transport`, {
    method: 'POST',
    timeoutMs: 20000,
  });
}

/**
 * POST /api/devices/reconnect → 200 DeviceDTO (global reconnect).
 * Sends NO body (reconnect-all semantics; backend reads req.body?.address).
 * @returns {Promise<DeviceDTO>}
 */
export function reconnectAll() {
  return request('/api/devices/reconnect', { method: 'POST' });
}

/**
 * Toggle/set the favorite flag via PUT /api/devices/:id  body: { isFavorite }.
 * @param {string} id
 * @param {boolean} isFavorite
 * @returns {Promise<DeviceDTO>}
 */
export function setFavorite(id, isFavorite) {
  return updateDevice(id, { isFavorite });
}

/**
 * @typedef {Object} SensorReadingResponseDTO
 * @property {string} did
 * @property {number} value
 * @property {string} unit
 * @property {boolean} withinRange
 * @property {[number, number]} range
 */

/**
 * GET /api/sensors/:id/readings → 200 SensorReadingResponseDTO.
 * 503 (BLE stub / no hardware) throws ApiError with .status === 503.
 * @param {string} did
 * @returns {Promise<SensorReadingResponseDTO>}
 */
export function readSensor(did) {
  return request(`/api/sensors/${encodeURIComponent(did)}/readings`);
}

/**
 * @typedef {Object} DiscoveryStartDTO
 * @property {string} runId
 */

/**
 * @typedef {Object} DiscoveredCodeDTO
 * @property {'PID'|'DID'} kind
 * @property {string} id                 - hex uppercase, sin 0x (p.ej. '0093', '0C')
 * @property {string} ecuAddress
 * @property {'SUPPORTED'|'NOT_SUPPORTED'|'LOCKED'|'NEGATIVE'|'INCONCLUSIVE'} status
 * @property {number} [payloadLength]
 * @property {number[]} [sampleBytes]
 * @property {number} [nrc]
 */

/**
 * @typedef {Object} DiscoveryReportDTO
 * @property {string} vehicleId
 * @property {string} ecuAddress
 * @property {DiscoveredCodeDTO[]} codes
 * @property {{scanned:number,supported:number,locked:number,inconclusive:number}} stats
 */

/**
 * @typedef {Object} DiscoveryStatusDTO
 * @property {boolean} running
 * @property {number} scanned
 * @property {number} total
 * @property {number} found
 * @property {DiscoveryReportDTO|null} report
 * @property {string|null} error
 */

/**
 * POST /api/discovery/start → 202 { runId }. Arranca un escaneo en background.
 * 409 (ya hay uno en curso) LANZA ApiError con .status === 409 (sin caso especial —
 * el llamador decide: p.ej. empezar a sondear igualmente). Ver mountSettings.
 * @returns {Promise<DiscoveryStartDTO>}
 */
export function startDiscovery() {
  return request('/api/discovery/start', { method: 'POST' });
}

/**
 * GET /api/discovery/status → 200 DiscoveryStatusDTO. Siempre 200 (nunca 409/503).
 * @returns {Promise<DiscoveryStatusDTO>}
 */
export function getDiscoveryStatus() {
  return request('/api/discovery/status');
}
