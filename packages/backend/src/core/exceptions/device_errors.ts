/**
 * Domain errors for device registration (SPEC 0002).
 *
 * Both carry a `statusCode` so `errorHandlerMiddleware` (api/middleware/
 * error_handler.ts) can map them to the correct HTTP response without the
 * controller/route needing to know domain error -> HTTP status mapping.
 */
export class InvalidDevicePayloadError extends Error {
  readonly statusCode = 400;

  constructor(message: string) {
    super(message);
    this.name = 'InvalidDevicePayloadError';
    Object.setPrototypeOf(this, InvalidDevicePayloadError.prototype);
  }
}

export class DuplicateDeviceError extends Error {
  readonly statusCode = 409;

  constructor(address: string) {
    super(`A device with address "${address}" is already registered.`);
    this.name = 'DuplicateDeviceError';
    Object.setPrototypeOf(this, DuplicateDeviceError.prototype);
  }
}

export class DeviceNotFoundError extends Error {
  readonly statusCode = 404;

  constructor(identifier: string) {
    super(`Device "${identifier}" was not found.`);
    this.name = 'DeviceNotFoundError';
    Object.setPrototypeOf(this, DeviceNotFoundError.prototype);
  }
}
