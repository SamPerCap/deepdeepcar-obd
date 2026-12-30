import { ISensorParser } from '@/core/interfaces/sensor_parser';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';
import { FormulaNotFoundError } from '@/core/exceptions/odx_error';
import { SensorValue, SensorValueRange } from '@/core/value_objects/sensor_reading';
import { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { FormulaStrategy, formulaStrategies } from '@/infrastructure/odx_formula_strategies';

/** BR5: default reportable precision — avoids values like 12.000000001. A formula may ask for more decimals. */
export const ODX_VALUE_PRECISION = 0.1;

/**
 * Translates raw UDS/CAN bytes into a readable SensorValue using the ODX
 * formula catalog. Standalone (does not depend on the UDS handler from
 * SPEC 0003, which is not implemented yet) — consumers hand it a DID and
 * the raw bytes already read off the bus.
 */
export class ODXTranslator implements ISensorParser {
  constructor(private readonly formulas: ReadonlyMap<string, ODXFormula>) {}

  parse(did: string, rawBytes: Buffer): SensorValue {
    const formula = this.getFormula(did);
    this.assertValidBytes(rawBytes);

    // Cast required: TS cannot correlate `formula`'s narrowed type with the
    // matching strategy signature across the mapped-type lookup (known
    // limitation of correlated unions). This is the only cast in the design.
    const strategy = formulaStrategies[formula.type] as FormulaStrategy;
    const rawValue = strategy(formula, rawBytes);

    return this.toSensorValue(formula, rawValue);
  }

  private getFormula(did: string): ODXFormula {
    const formula = this.formulas.get(did);
    if (!formula) {
      throw new FormulaNotFoundError(did);
    }
    return formula;
  }

  private assertValidBytes(rawBytes: Buffer): void {
    if (!rawBytes || rawBytes.length === 0) {
      throw new InvalidSensorDataError('Invalid sensor data: raw byte buffer is empty.');
    }
    // Buffers longer than 1 byte are accepted; every current strategy
    // reads only rawBytes[0], extra bytes are simply ignored.
  }

  private toSensorValue(formula: ODXFormula, rawValue: number): SensorValue {
    const value = roundTo(rawValue, 'decimals' in formula ? formula.decimals : undefined);
    return SensorValue.create({ value, unit: formula.unit, range: this.rangeOf(formula) });
  }

  private rangeOf(formula: ODXFormula): SensorValueRange {
    if (formula.type === 'BITFIELD') {
      return [0, 1];
    }
    return [formula.normalRange.min, formula.normalRange.max];
  }
}

function roundTo(value: number, decimals: number = 1): number {
  const places = Math.max(1, decimals);
  const precision = Math.min(ODX_VALUE_PRECISION, 10 ** -places);
  return Number((Math.round(value / precision) * precision).toFixed(places));
}
