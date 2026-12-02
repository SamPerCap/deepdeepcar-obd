/**
 * @typedef {'connected' | 'disconnected'} HealthState
 */

/**
 * Ping the backend /health endpoint once and classify the connection.
 * Never throws: any fetch rejection, timeout, non-200 status, or a body
 * whose `status` !== 'ok' resolves to 'disconnected'.
 * @param {number} [timeoutMs=3000]
 * @returns {Promise<HealthState>} 'connected' iff HTTP 200 and body.status === 'ok'.
 */
export async function pingHealth(timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch('/health', { signal: controller.signal });
    if (!res.ok) return 'disconnected';
    const body = await res.json();
    return body && body.status === 'ok' ? 'connected' : 'disconnected';
  } catch {
    return 'disconnected';
  } finally {
    clearTimeout(timer);
  }
}
