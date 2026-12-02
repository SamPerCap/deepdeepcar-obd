/**
 * Base class for domain parsing/validation errors.
 * Keeping a common base lets callers catch all parse-related failures
 * with a single `instanceof ParseError` check if they need to.
 */
export abstract class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class InvalidBLEAddressError extends ParseError {
  constructor(value: unknown) {
    super(`Invalid BLE address: "${String(value)}". Expected format XX:XX:XX:XX:XX:XX.`);
  }
}

export class InvalidDiagnosticIdentifierError extends ParseError {
  /** Client-supplied identifier is malformed → HTTP 400 via error middleware. */
  readonly statusCode = 400;

  constructor(value: unknown) {
    super(`Invalid diagnostic identifier: "${String(value)}". Expected format IDE followed by hex digits.`);
  }
}

export class InvalidDiscoveredCodeError extends ParseError {
  /** Malformed discovered-code fields → HTTP 400 (consistent with sibling validation errors). */
  readonly statusCode = 400;

  constructor(field: string, value: unknown) {
    super(`Invalid DiscoveredCode.${field}: ${String(value)}`);
  }
}

export class InvalidSensorValueError extends ParseError {
  constructor(message: string) {
    super(message);
  }
}

/** Raised when raw sensor bytes are missing/empty and cannot be translated. */
export class InvalidSensorDataError extends ParseError {
  constructor(message: string) {
    super(message);
  }
}
