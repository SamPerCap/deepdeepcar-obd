import fc from 'fast-check';
import {
  DEFAULT_PEDAL_FULL,
  DEFAULT_PEDAL_REST,
  EMPTY_PEDAL_CALIBRATION,
  MIN_PEDAL_SPAN,
  isPedalRef,
  observePedal,
  pedalRange,
  pedalTravel,
  pedalTravelText,
  type PedalCalibration
} from './pedal_travel';

const learn = (...raws: number[]): PedalCalibration => raws.reduce(observePedal, EMPTY_PEDAL_CALIBRATION);

describe('pedalTravel (SPEC 0059 RF3, AC2)', () => {
  it('maps the learned rest to 0 and the learned full to 100', () => {
    // OBDb 2023 Ibiza PID 49: 14.1 % foot off, 72.9 % pressed.
    const cal = learn(14.1, 40, 72.9);
    expect(pedalTravel(14.1, cal)).toBe(0);
    expect(pedalTravel(72.9, cal)).toBe(100);
    expect(pedalTravel((14.1 + 72.9) / 2, cal)).toBeCloseTo(50, 9);
  });

  it('clamps below rest and above full', () => {
    const cal = learn(14.1, 72.9);
    expect(pedalTravel(5, cal)).toBe(0);
    expect(pedalTravel(99, cal)).toBe(100);
  });

  it('uses the defaults (14 % / 80 %) before anything is learned', () => {
    expect(pedalRange(EMPTY_PEDAL_CALIBRATION)).toEqual({ rest: DEFAULT_PEDAL_REST, full: DEFAULT_PEDAL_FULL });
    expect(pedalTravel(14, EMPTY_PEDAL_CALIBRATION)).toBe(0);
    expect(pedalTravel(80, EMPTY_PEDAL_CALIBRATION)).toBe(100);
  });

  it('keeps the default full until the learned span reaches 40 points', () => {
    expect(pedalRange(learn(14, 53.9))).toEqual({ rest: 14, full: DEFAULT_PEDAL_FULL });
    expect(pedalRange(learn(14, 54))).toEqual({ rest: 14, full: 54 });
  });

  it('a sensor resting unusually high still gets a 40-point span', () => {
    expect(pedalRange(learn(50))).toEqual({ rest: 50, full: 50 + MIN_PEDAL_SPAN });
  });

  it('ignores readings that are not a percentage', () => {
    const cal = learn(14, 72);
    for (const bad of [NaN, Infinity, -1, 101]) expect(observePedal(cal, bad)).toBe(cal);
  });

  it('returns the same object when a reading changes nothing (no needless persistence)', () => {
    const cal = learn(14, 72);
    expect(observePedal(cal, 30)).toBe(cal);
  });

  it('formats «Pisado: N %»', () => {
    expect(pedalTravelText(43.5, learn(14.1, 72.9))).toBe('Pisado: 50 %');
  });

  it('only the pedal PIDs get the line', () => {
    expect(isPedalRef('PID:49')).toBe(true);
    expect(isPedalRef('PID:4A')).toBe(true);
    expect(isPedalRef('PID:11')).toBe(false);
  });

  const raw = fc.double({ min: 0, max: 100, noNaN: true });

  it('property: travel is always within 0..100 and monotonic in the raw value', () => {
    fc.assert(
      fc.property(fc.array(raw, { maxLength: 20 }), raw, raw, (seen, a, b) => {
        const cal = learn(...seen);
        const ta = pedalTravel(a, cal);
        const tb = pedalTravel(b, cal);
        expect(ta).toBeGreaterThanOrEqual(0);
        expect(ta).toBeLessThanOrEqual(100);
        if (a <= b) expect(ta).toBeLessThanOrEqual(tb);
      })
    );
  });

  it('property: the calibration never shrinks and its range keeps a 40-point span', () => {
    fc.assert(
      fc.property(fc.array(raw, { minLength: 1, maxLength: 30 }), (seen) => {
        let cal = EMPTY_PEDAL_CALIBRATION;
        for (const r of seen) {
          const next = observePedal(cal, r);
          if (cal.minSeen !== null && next.minSeen !== null) expect(next.minSeen).toBeLessThanOrEqual(cal.minSeen);
          if (cal.maxSeen !== null && next.maxSeen !== null) expect(next.maxSeen).toBeGreaterThanOrEqual(cal.maxSeen);
          cal = next;
        }
        expect(cal.minSeen).toBe(Math.min(...seen));
        expect(cal.maxSeen).toBe(Math.max(...seen));
        const { rest, full } = pedalRange(cal);
        expect(full - rest).toBeGreaterThanOrEqual(MIN_PEDAL_SPAN - 1e-9); // rest + span in floating point
      })
    );
  });
});
