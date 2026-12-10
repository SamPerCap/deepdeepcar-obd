import { applyCorrection, correctionFormulaText } from './sensor_correction';

describe('applyCorrection (SPEC 0079 AC1)', () => {
  it('scales and offsets', () => {
    const value = 170 * (100 / 255);
    expect(applyCorrection(value, { mul: 1.5, add: 0 })).toBeCloseTo(value * 1.5, 10);
    expect(applyCorrection(10, { mul: 2, add: -3 })).toBe(10 * 2 - 3);
  });

  it('clamps to max and min when given', () => {
    const full = 255 * (100 / 255);
    expect(applyCorrection(full, { mul: 1.5, add: 0, max: 100 })).toBe(100);
    expect(applyCorrection(1, { mul: 1, add: -5, min: 0 })).toBe(0);
    expect(applyCorrection(50, { mul: 1, add: 0, min: 0, max: 100 })).toBe(50);
  });
});

describe('correctionFormulaText', () => {
  it('lists only the parts that change the value', () => {
    expect(correctionFormulaText({ mul: 1.5, add: 0, max: 100 })).toBe('× 1,5 · máx. 100');
    expect(correctionFormulaText({ mul: 1, add: -2.5, min: 0 })).toBe('− 2,5 · mín. 0');
    expect(correctionFormulaText({ mul: 1, add: 3 })).toBe('+ 3');
  });
});
