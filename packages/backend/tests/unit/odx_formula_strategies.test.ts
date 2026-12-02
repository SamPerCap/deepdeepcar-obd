import { formulaStrategies } from '@/infrastructure/odx_formula_strategies';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';
import { ODXFormula } from '@/infrastructure/odx_formula_schema';

describe('formulaStrategies (ODX formula pure functions)', () => {
  describe('LINEAR', () => {
    it('computes value = bytes[0] * scale + offset', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Linear',
        type: 'LINEAR',
        scale: 0.5,
        offset: 0,
        unit: 'bar',
        normalRange: { min: 5, max: 16 }
      };

      const value = formulaStrategies.LINEAR(formula, Buffer.from([0x18]));

      expect(value).toBe(12);
    });

    it('applies a non-zero offset', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Linear With Offset',
        type: 'LINEAR',
        scale: 1,
        offset: 10,
        unit: 'mA',
        normalRange: { min: 0, max: 300 }
      };

      const value = formulaStrategies.LINEAR(formula, Buffer.from([0x05]));

      expect(value).toBe(15);
    });

    it('computes the raw (unrounded) product for scale 0.1 (byte 0x03) — IEEE754 correction is ODXTranslator responsibility, not the strategy', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Precision',
        type: 'LINEAR',
        scale: 0.1,
        offset: 0,
        unit: 'bar',
        normalRange: { min: 0, max: 25 }
      };

      const value = formulaStrategies.LINEAR(formula, Buffer.from([0x03]));

      expect(value).toBeCloseTo(0.3, 10);
    });

    it('only reads the first byte, ignoring any extra bytes in the buffer', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Linear',
        type: 'LINEAR',
        scale: 0.5,
        offset: 0,
        unit: 'bar',
        normalRange: { min: 5, max: 16 }
      };

      const value = formulaStrategies.LINEAR(formula, Buffer.from([0x18, 0xaa]));

      expect(value).toBe(12);
    });
  });

  describe('BITFIELD', () => {
    it('extracts bit 0 (bitPosition 0): 0x01 -> 1', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Bitfield',
        type: 'BITFIELD',
        bitPosition: 0,
        unit: 'boolean'
      };

      expect(formulaStrategies.BITFIELD(formula, Buffer.from([0x01]))).toBe(1);
    });

    it('extracts bit 0 (bitPosition 0): 0x00 -> 0', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Bitfield',
        type: 'BITFIELD',
        bitPosition: 0,
        unit: 'boolean'
      };

      expect(formulaStrategies.BITFIELD(formula, Buffer.from([0x00]))).toBe(0);
    });

    it('extracts bit 1 (bitPosition 1): 0x02 -> 1', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Bitfield',
        type: 'BITFIELD',
        bitPosition: 1,
        unit: 'boolean'
      };

      expect(formulaStrategies.BITFIELD(formula, Buffer.from([0x02]))).toBe(1);
    });

    it('extracts bit 1 (bitPosition 1): 0x01 -> 0', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Bitfield',
        type: 'BITFIELD',
        bitPosition: 1,
        unit: 'boolean'
      };

      expect(formulaStrategies.BITFIELD(formula, Buffer.from([0x01]))).toBe(0);
    });

    it('extracts bit 1 (bitPosition 1): 0x03 -> 1', () => {
      const formula: ODXFormula = {
        name: 'Synthetic Bitfield',
        type: 'BITFIELD',
        bitPosition: 1,
        unit: 'boolean'
      };

      expect(formulaStrategies.BITFIELD(formula, Buffer.from([0x03]))).toBe(1);
    });
  });

  describe('LOOKUP', () => {
    const lookupFormula: ODXFormula = {
      name: 'Synthetic Lookup',
      type: 'LOOKUP',
      table: { '0x00': 0, '0x01': 1, '0x02': 2 },
      unit: 'state',
      normalRange: { min: 0, max: 2 }
    };

    it('resolves a byte present in the table', () => {
      expect(formulaStrategies.LOOKUP(lookupFormula, Buffer.from([0x01]))).toBe(1);
    });

    it('resolves the first entry (0x00 -> 0)', () => {
      expect(formulaStrategies.LOOKUP(lookupFormula, Buffer.from([0x00]))).toBe(0);
    });

    it('resolves the last entry (0x02 -> 2)', () => {
      expect(formulaStrategies.LOOKUP(lookupFormula, Buffer.from([0x02]))).toBe(2);
    });

    it('throws InvalidSensorDataError when the byte has no table entry', () => {
      expect(() => formulaStrategies.LOOKUP(lookupFormula, Buffer.from([0x7f]))).toThrow(
        InvalidSensorDataError
      );
    });
  });
});
