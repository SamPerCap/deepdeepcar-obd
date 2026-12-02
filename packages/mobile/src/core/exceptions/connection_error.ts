/**
 * Raised when a device connector fails to establish, use, or maintain
 * a connection to a physical device (BLE, Serial, ...).
 */
export class ConnectionError extends Error {
  readonly statusCode = 503;
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'ConnectionError';
    Object.setPrototypeOf(this, ConnectionError.prototype);
  }
}
