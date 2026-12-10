const mockLogZodError = jest.fn();
jest.mock('@/lib/logger', () => ({ logZodError: (...args: unknown[]) => mockLogZodError(...args) }));

import { correctionFor, parseSensorCorrections } from './sensor_corrections';
import bundled from './sensor_corrections.json';

const valid = {
  vehicleId: 'v',
  ref: 'PID:2F',
  mul: 1.5,
  add: 0,
  max: 100,
  reason: 'r',
  evidence: 'e'
};

describe('sensor_corrections (SPEC 0079 AC2)', () => {
  beforeEach(() => mockLogZodError.mockClear());

  it('the bundled file validates', () => {
    expect(parseSensorCorrections(bundled)).toHaveLength(bundled.corrections.length);
    expect(mockLogZodError).not.toHaveBeenCalled();
  });

  it('returns the Ibiza PID 2F entry and null for other refs or vehicles', () => {
    expect(correctionFor('PID:2F')).toMatchObject({ vehicleId: 'seat-ibiza-6f', mul: 1.5, add: 0, max: 100 });
    expect(correctionFor('PID:0C')).toBeNull();
    expect(correctionFor('PID:2F', 'other-car')).toBeNull();
  });

  it.each([
    ['mul 0', { ...valid, mul: 0 }],
    ['min above max', { ...valid, min: 100, max: 0 }],
    ['bad ref', { ...valid, ref: 'fuel' }],
    ['empty reason', { ...valid, reason: '' }],
    ['unknown field', { ...valid, scale: 2 }]
  ])('an invalid file (%s) yields no corrections and one zod log', (_name, entry) => {
    expect(parseSensorCorrections({ corrections: [entry] })).toEqual([]);
    expect(mockLogZodError).toHaveBeenCalledTimes(1);
  });

  it('rejects duplicate vehicle + ref', () => {
    expect(parseSensorCorrections({ corrections: [valid, valid] })).toEqual([]);
  });
});
