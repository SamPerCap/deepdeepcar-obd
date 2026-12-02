/**
 * Raised when the code catalog cannot be written to or read/parsed from
 * disk. Wraps the underlying fs/parse error as `cause`. HTTP 500 (internal
 * persistence failure, not a client error).
 */
export class CatalogPersistenceError extends Error {
  readonly statusCode = 500;
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'CatalogPersistenceError';
    Object.setPrototypeOf(this, CatalogPersistenceError.prototype);
  }
}
