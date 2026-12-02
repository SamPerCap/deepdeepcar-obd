import { Buffer } from 'buffer';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';
import { formulaStrategies } from './odx_formula_strategies';
import type { BytesLinearFormula } from './odx_formula_schema';

const RPM_FORMULA: BytesLinearFormula = {
  name: 'Régimen motor',
  type: 'BYTES_LINEAR',
  bytes: 2,
  mul: 1,
  div: 4,
  offset: 0,
  unit: 'rpm',
  normalRange: { min: 0, max: 16383.75 }
};

describe('applyBytesLinear (estrategia BYTES_LINEAR, SPEC 0032)', () => {
  it('decodifica big-endian con mul/div/offset: [0x1A, 0xF8] → 1726', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8]))).toBe(1726);
  });

  it('ignora bytes sobrantes tras formula.bytes', () => {
    expect(formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a, 0xf8, 0xff]))).toBe(1726);
  });

  it('lanza InvalidSensorDataError si llegan menos bytes de los requeridos', () => {
    expect(() => formulaStrategies.BYTES_LINEAR(RPM_FORMULA, Buffer.from([0x1a]))).toThrow(InvalidSensorDataError);
  });
});
