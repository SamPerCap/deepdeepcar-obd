import { ODXTranslator, ODX_VALUE_PRECISION } from '@/infrastructure/odx_translator';
import { ODXError, FormulaNotFoundError } from '@/core/exceptions/odx_error';
import { InvalidSensorDataError, ParseError } from '@/core/exceptions/parse_error';
import { SensorValue } from '@/core/value_objects/sensor_reading';
import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

describe('ODXTranslator', () => {
  describe('synthetic formulas (isolated from the production catalog)', () => {
    const linearFormula: ODXFormula = {
      name: 'Synthetic Linear',
      type: 'LINEAR',
      scale: 0.1,
      offset: 0,
      unit: 'bar',
      normalRange: { min: 0, max: 25 }
    };

    const bitfieldFormula: ODXFormula = {
      name: 'Synthetic Bitfield',
      type: 'BITFIELD',
      bitPosition: 1,
      unit: 'boolean'
    };

    const lookupFormula: ODXFormula = {
      name: 'Synthetic Lookup',
      type: 'LOOKUP',
      table: { '0x00': 0, '0x01': 1, '0x02': 2 },
      unit: 'state',
      normalRange: { min: 0, max: 2 }
    };

    function buildTranslator(formulas: Record<string, ODXFormula>): ODXTranslator {
      return new ODXTranslator(new Map(Object.entries(formulas)));
    }

    it('exports ODX_VALUE_PRECISION as 0.1', () => {
      expect(ODX_VALUE_PRECISION).toBe(0.1);
    });

    it('translates a LINEAR formula with IEEE754-safe rounding (byte 0x03, scale 0.1 -> exactly 0.3)', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      const result = translator.parse('IDE_SYNTH', Buffer.from([0x03]));

      expect(result.value).toBe(0.3);
    });

    it('returns a result that is an instance of SensorValue exposing value/unit/range and isWithinRange()', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      const result = translator.parse('IDE_SYNTH', Buffer.from([0x03]));

      expect(result).toBeInstanceOf(SensorValue);
      expect(result.value).toBe(0.3);
      expect(result.unit).toBe('bar');
      expect(result.range).toEqual([0, 25]);
      expect(typeof result.isWithinRange).toBe('function');
      expect(result.isWithinRange()).toBe(true);
    });

    it('BITFIELD results always have range [0, 1]', () => {
      const translator = buildTranslator({ IDE_SYNTH: bitfieldFormula });

      const result = translator.parse('IDE_SYNTH', Buffer.from([0x02]));

      expect(result.range).toEqual([0, 1]);
      expect(result.value).toBe(1);
    });

    it('BITFIELD bitPosition 1: 0x02 -> 1', () => {
      const translator = buildTranslator({ IDE_SYNTH: bitfieldFormula });
      expect(translator.parse('IDE_SYNTH', Buffer.from([0x02])).value).toBe(1);
    });

    it('BITFIELD bitPosition 1: 0x01 -> 0', () => {
      const translator = buildTranslator({ IDE_SYNTH: bitfieldFormula });
      expect(translator.parse('IDE_SYNTH', Buffer.from([0x01])).value).toBe(0);
    });

    it('BITFIELD bitPosition 1: 0x03 -> 1', () => {
      const translator = buildTranslator({ IDE_SYNTH: bitfieldFormula });
      expect(translator.parse('IDE_SYNTH', Buffer.from([0x03])).value).toBe(1);
    });

    it('LOOKUP resolves a mapped byte to its table value', () => {
      const translator = buildTranslator({ IDE_SYNTH: lookupFormula });
      expect(translator.parse('IDE_SYNTH', Buffer.from([0x01])).value).toBe(1);
    });

    it('LOOKUP throws InvalidSensorDataError for a byte with no table entry', () => {
      const translator = buildTranslator({ IDE_SYNTH: lookupFormula });
      expect(() => translator.parse('IDE_SYNTH', Buffer.from([0x7f]))).toThrow(
        InvalidSensorDataError
      );
    });

    it('throws FormulaNotFoundError for an unknown DID', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      expect(() => translator.parse('IDE99999', Buffer.from([0x01]))).toThrow(
        FormulaNotFoundError
      );
    });

    it('FormulaNotFoundError is an instance of ODXError and ParseError', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      try {
        translator.parse('IDE99999', Buffer.from([0x01]));
        fail('expected translator.parse to throw for an unknown DID');
      } catch (error) {
        expect(error).toBeInstanceOf(FormulaNotFoundError);
        expect(error).toBeInstanceOf(ODXError);
        expect(error).toBeInstanceOf(ParseError);
      }
    });

    it('FormulaNotFoundError message starts with "DID not found:"', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      expect(() => translator.parse('IDE99999', Buffer.from([0x01]))).toThrow(
        /^DID not found:/
      );
    });

    it('validates the formula BEFORE the bytes: unknown DID + empty buffer throws ODXError, not InvalidSensorDataError', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      try {
        translator.parse('IDE99999', Buffer.alloc(0));
        fail('expected translator.parse to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(ODXError);
        expect(error).not.toBeInstanceOf(InvalidSensorDataError);
      }
    });

    it('throws InvalidSensorDataError for an empty buffer on a known DID', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      expect(() => translator.parse('IDE_SYNTH', Buffer.alloc(0))).toThrow(
        InvalidSensorDataError
      );
    });

    it('empty buffer error is an instance of ParseError', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      try {
        translator.parse('IDE_SYNTH', Buffer.alloc(0));
        fail('expected translator.parse to throw for an empty buffer');
      } catch (error) {
        expect(error).toBeInstanceOf(ParseError);
      }
    });

    it('throws InvalidSensorDataError for null/undefined rawBytes on a known DID', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      // @ts-expect-error - deliberately testing runtime guard
      expect(() => translator.parse('IDE_SYNTH', null)).toThrow(InvalidSensorDataError);
      // @ts-expect-error - deliberately testing runtime guard
      expect(() => translator.parse('IDE_SYNTH', undefined)).toThrow(InvalidSensorDataError);
    });

    it('ignores extra bytes beyond the first one', () => {
      const translator = buildTranslator({ IDE_SYNTH: linearFormula });

      const result = translator.parse('IDE_SYNTH', Buffer.from([0x03, 0xff, 0xff]));

      expect(result.value).toBe(0.3);
    });
  });

  describe('production catalog (CA1-CA8 acceptance scenarios)', () => {
    let translator: ODXTranslator;

    beforeEach(() => {
      translator = new ODXTranslator(loadOdxFormulas());
    });

    it('CA1: IDE00193 byte 0x18 -> exactly 12 bar (no floating point drift)', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x18]));

      expect(result.value).toBe(12);
      expect(result.unit).toBe('bar');
    });

    it('CA2: IDE00201 byte 0x32 -> 50 mA', () => {
      const result = translator.parse('IDE00201', Buffer.from([0x32]));

      expect(result.value).toBe(50);
      expect(result.unit).toBe('mA');
    });

    it('CA3: IDE00202 byte 0x01 -> value 1, unit boolean, range [0, 1]', () => {
      const result = translator.parse('IDE00202', Buffer.from([0x01]));

      expect(result.value).toBe(1);
      expect(result.unit).toBe('boolean');
      expect(result.range).toEqual([0, 1]);
    });

    it('CA4: out-of-range sensor reading (IDE00193 -> 1.0 bar) is flagged isWithinRange() === false, without throwing', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x02]));

      expect(result.value).toBe(1);
      expect(result.isWithinRange()).toBe(false);
    });

    it('CA5: unknown DID throws an ODXError ("DID not found")', () => {
      expect(() => translator.parse('IDE99999', Buffer.from([0x01]))).toThrow(/DID not found/);

      try {
        translator.parse('IDE99999', Buffer.from([0x01]));
        fail('expected translator.parse to throw for an unknown DID');
      } catch (error) {
        expect(error).toBeInstanceOf(ODXError);
      }
    });

    it('CA6: empty buffer throws a ParseError ("Invalid data")', () => {
      expect(() => translator.parse('IDE00193', Buffer.alloc(0))).toThrow(InvalidSensorDataError);

      try {
        translator.parse('IDE00193', Buffer.alloc(0));
        fail('expected translator.parse to throw for an empty buffer');
      } catch (error) {
        expect(error).toBeInstanceOf(ParseError);
      }
    });

    it('CA7: multiple formula types resolve correctly (LINEAR IDE00193, LINEAR IDE00201, BITFIELD IDE00202)', () => {
      expect(translator.parse('IDE00193', Buffer.from([0x18])).value).toBe(12);
      expect(translator.parse('IDE00201', Buffer.from([0x32])).value).toBe(50);
      expect(translator.parse('IDE00202', Buffer.from([0x00])).value).toBe(0);
    });

    it('IDE00193 with byte 0xFF -> 127.5 bar, out of range (isWithinRange() === false)', () => {
      const result = translator.parse('IDE00193', Buffer.from([0xff]));

      expect(result.value).toBe(127.5);
      expect(result.isWithinRange()).toBe(false);
    });

    it('IDE00201 with byte 0x00 -> 0 mA, within range (isWithinRange() === true)', () => {
      const result = translator.parse('IDE00201', Buffer.from([0x00]));

      expect(result.value).toBe(0);
      expect(result.isWithinRange()).toBe(true);
    });

    it('IDE00202 with byte 0x00 -> value 0, within range (isWithinRange() === true)', () => {
      const result = translator.parse('IDE00202', Buffer.from([0x00]));

      expect(result.value).toBe(0);
      expect(result.isWithinRange()).toBe(true);
    });

    it('IDE00193 out of range on both sides without throwing: byte 0x02 -> 1.0 bar (below min), false', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x02]));

      expect(result.value).toBe(1);
      expect(result.isWithinRange()).toBe(false);
    });

    it('IDE00193 out of range on both sides without throwing: byte 0xff -> 127.5 bar (above max), false', () => {
      const result = translator.parse('IDE00193', Buffer.from([0xff]));

      expect(result.isWithinRange()).toBe(false);
    });

    it('IDE00193 inclusive lower bound: byte 0x0a -> 5.0 bar, within range', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x0a]));

      expect(result.value).toBe(5);
      expect(result.isWithinRange()).toBe(true);
    });

    it('IDE00193 inclusive upper bound: byte 0x20 -> 16.0 bar, within range', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x20]));

      expect(result.value).toBe(16);
      expect(result.isWithinRange()).toBe(true);
    });

    it('CA8 / extra bytes: IDE00193 with trailing extra byte still resolves to 12.0 without error', () => {
      const result = translator.parse('IDE00193', Buffer.from([0x18, 0xaa]));

      expect(result.value).toBe(12);
    });
  });
});
