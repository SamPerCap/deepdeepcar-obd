/** Generic transport timeout (reusable across UDS/Serial). HTTP 504. */
export class TimeoutError extends Error {
  readonly statusCode = 504;
  readonly timeoutMs: number;
  constructor(timeoutMs: number, operation?: string) {
    super(`Operation ${operation ? `"${operation}" ` : ''}timed out after ${timeoutMs}ms.`);
    this.name = 'TimeoutError';
    this.timeoutMs = timeoutMs;
    Object.setPrototypeOf(this, TimeoutError.prototype);
  }
}
