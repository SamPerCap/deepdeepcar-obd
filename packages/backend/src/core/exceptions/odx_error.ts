import { ParseError } from '@/core/exceptions/parse_error';

/**
 * Base class for ODX-formula-related failures (catalog lookup/config
 * issues), as opposed to raw-byte validation failures (ParseError
 * subclasses defined in parse_error.ts).
 */
export abstract class ODXError extends ParseError {
  constructor(message: string) {
    super(message);
  }
}

export class FormulaNotFoundError extends ODXError {
  constructor(did: string) {
    super(`DID not found: "${did}" has no ODX formula registered.`);
  }
}

export class InvalidFormulaConfigError extends ODXError {
  constructor(detail: string) {
    super(`Invalid ODX formula config: ${detail}`);
  }
}
