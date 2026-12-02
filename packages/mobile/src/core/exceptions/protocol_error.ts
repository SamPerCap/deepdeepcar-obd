/**
 * Raised when a protocol handler (e.g. UDS/ISO 14229) receives a negative
 * response or otherwise cannot complete a diagnostic session operation.
 */
export class ProtocolError extends Error {
  readonly statusCode: number = 502;
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'ProtocolError';
    Object.setPrototypeOf(this, ProtocolError.prototype);
  }
}
