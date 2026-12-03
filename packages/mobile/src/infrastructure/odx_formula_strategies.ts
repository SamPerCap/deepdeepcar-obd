import { InvalidSensorDataError } from '@/core/exceptions/parse_error';
import {
  BitfieldFormula,
  BytesLinearFormula,
  LinearFormula,
  LookupFormula,
  ODXFormula,
  ODXFormulaType
} from '@/infrastructure/odx_formula_schema';

/**
 * A strategy converts a formula + raw bytes into the raw numeric reading
 * (before rounding/range-wrapping, which ODXTranslator handles).
 */
export type FormulaStrategy<F extends ODXFormula = ODXFormula> = (formula: F, rawBytes: Buffer) => number;

function applyLinear(formula: LinearFormula, rawBytes: Buffer): number {
  return rawBytes[0] * formula.scale + formula.offset;
}

function applyBitfield(formula: BitfieldFormula, rawBytes: Buffer): number {
  return (rawBytes[0] >> formula.bitPosition) & 1;
}

/** Canonical lookup key format: lowercase '0x' + 2-digit hex, e.g. 0x1a. */
function toCanonicalHexKey(byte: number): string {
  return '0x' + byte.toString(16).padStart(2, '0').toLowerCase();
}

function applyLookup(formula: LookupFormula, rawBytes: Buffer): number {
  const key = toCanonicalHexKey(rawBytes[0]);
  const normalizedTable = normalizeTableKeys(formula.table);
  const value = normalizedTable[key];
  if (value === undefined) {
    throw new InvalidSensorDataError(`No lookup entry for byte 0x${rawBytes[0].toString(16)} (key "${key}").`);
  }
  return value;
}

function normalizeTableKeys(table: Record<string, number>): Record<string, number> {
  const normalized: Record<string, number> = {};
  for (const [key, value] of Object.entries(table)) {
    normalized[key.toLowerCase()] = value;
  }
  return normalized;
}

function applyBytesLinear(formula: BytesLinearFormula, rawBytes: Buffer): number {
  if (rawBytes.length < formula.bytes) {
    throw new InvalidSensorDataError(
      `BYTES_LINEAR requires ${formula.bytes} byte(s), got ${rawBytes.length}.`
    );
  }
  let raw = 0;
  for (let i = 0; i < formula.bytes; i += 1) {
    raw = raw * 256 + rawBytes[i];
  }
  if (formula.signed === true) {
    const range = 256 ** formula.bytes;
    if (raw >= range / 2) raw -= range;
  }
  return (raw * formula.mul) / formula.div + formula.offset;
}

/**
 * Exhaustive strategy map keyed by formula type. The mapped type over
 * ODXFormulaType gives compile-time exhaustiveness: adding a new formula
 * type to the schema without adding a matching strategy here is a
 * compilation error, not a runtime gap.
 */
export const formulaStrategies: { readonly [K in ODXFormulaType]: FormulaStrategy<Extract<ODXFormula, { type: K }>> } = {
  LINEAR: applyLinear,
  BITFIELD: applyBitfield,
  LOOKUP: applyLookup,
  BYTES_LINEAR: applyBytesLinear
};
