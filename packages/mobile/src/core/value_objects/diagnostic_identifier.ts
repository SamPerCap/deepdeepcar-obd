import { InvalidDiagnosticIdentifierError } from '@/core/exceptions/parse_error';

const DIAGNOSTIC_IDENTIFIER_PATTERN = /^IDE[0-9A-F]+$/;
const IDE_PREFIX = 'IDE';

/**
 * Value object representing a UDS/ODX Diagnostic Identifier (DID),
 * e.g. IDE00193 (coolant pressure). Always normalized to uppercase.
 */
export class DiagnosticIdentifier {
  private constructor(private readonly normalized: string) {}

  static create(rawValue: string): DiagnosticIdentifier {
    if (typeof rawValue !== 'string' || rawValue.length === 0) {
      throw new InvalidDiagnosticIdentifierError(rawValue);
    }

    const normalized = rawValue.toUpperCase();
    if (!DIAGNOSTIC_IDENTIFIER_PATTERN.test(normalized)) {
      throw new InvalidDiagnosticIdentifierError(rawValue);
    }

    return new DiagnosticIdentifier(normalized);
  }

  get value(): string {
    return this.normalized;
  }

  /** Raw hex portion without the IDE prefix, e.g. "00193" for "IDE00193". */
  get hexCode(): string {
    return this.normalized.slice(IDE_PREFIX.length);
  }

  equals(other: DiagnosticIdentifier): boolean {
    return this.normalized === other.normalized;
  }

  toString(): string {
    return this.normalized;
  }
}
