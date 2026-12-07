import { resolveSegment } from './segments';

const SEGMENTS = [
  { key: 'faults', label: 'Averías' },
  { key: 'health', label: 'Salud' },
] as const;

describe('resolveSegment (SPEC 0072)', () => {
  it('defaults to the first segment without a param', () => {
    expect(resolveSegment(SEGMENTS, undefined)).toBe('faults');
  });

  it('returns the named segment', () => {
    expect(resolveSegment(SEGMENTS, 'health')).toBe('health');
  });

  it('ignores an unknown or non-string param (params are untyped at runtime)', () => {
    expect(resolveSegment(SEGMENTS, 'sweep')).toBe('faults');
    expect(resolveSegment(SEGMENTS, 3)).toBe('faults');
    expect(resolveSegment(SEGMENTS, null)).toBe('faults');
  });
});
