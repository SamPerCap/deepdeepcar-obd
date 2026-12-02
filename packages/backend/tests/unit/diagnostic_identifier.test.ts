import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { InvalidDiagnosticIdentifierError } from '@/core/exceptions/parse_error';

describe('DiagnosticIdentifier (Value Object)', () => {
  describe('valid identifiers', () => {
    it.each(['IDE00193', 'IDE00201', 'IDEFFFF', 'IDE0000'])(
      'accepts well-formed identifier "%s"',
      (value) => {
        const did = DiagnosticIdentifier.create(value);
        expect(did.value).toBe(value.toUpperCase());
      }
    );

    it('normalizes lowercase hex suffix to uppercase', () => {
      const did = DiagnosticIdentifier.create('ide00193');
      expect(did.value).toBe('IDE00193');
    });

    it('exposes the raw hex portion without the IDE prefix', () => {
      const did = DiagnosticIdentifier.create('IDE00193');
      expect(did.hexCode).toBe('00193');
    });

    it('supports equality comparison', () => {
      const a = DiagnosticIdentifier.create('IDE00193');
      const b = DiagnosticIdentifier.create('ide00193');
      expect(a.equals(b)).toBe(true);
    });
  });

  describe('invalid identifiers', () => {
    it.each([
      ['missing IDE prefix', '00193'],
      ['wrong prefix', 'ABC00193'],
      ['non-hex characters after prefix', 'IDEZZZZZ'],
      ['empty hex portion', 'IDE'],
      ['contains spaces', 'IDE 00193'],
      ['random string', 'not-a-did']
    ])('rejects malformed identifier: %s ("%s")', (_label, value) => {
      expect(() => DiagnosticIdentifier.create(value)).toThrow(
        InvalidDiagnosticIdentifierError
      );
    });

    it('rejects empty string', () => {
      expect(() => DiagnosticIdentifier.create('')).toThrow(
        InvalidDiagnosticIdentifierError
      );
    });

    it('rejects null', () => {
      // @ts-expect-error - deliberately testing runtime guard
      expect(() => DiagnosticIdentifier.create(null)).toThrow(
        InvalidDiagnosticIdentifierError
      );
    });

    it('rejects undefined', () => {
      // @ts-expect-error - deliberately testing runtime guard
      expect(() => DiagnosticIdentifier.create(undefined)).toThrow(
        InvalidDiagnosticIdentifierError
      );
    });
  });
});
