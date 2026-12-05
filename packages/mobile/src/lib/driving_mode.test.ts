import { nextDrivingState, isDrivingRestricted, DRIVING_ENTER_KMH, DRIVING_EXIT_KMH } from './driving_mode';

describe('driving_mode (P1-17)', () => {
  it('enters above 5 km/h', () => {
    expect(nextDrivingState(false, DRIVING_ENTER_KMH)).toBe(false);
    expect(nextDrivingState(false, 6)).toBe(true);
  });
  it('hysteresis: does not leave until almost stopped', () => {
    expect(nextDrivingState(true, 3)).toBe(true);
    expect(nextDrivingState(true, DRIVING_EXIT_KMH)).toBe(false);
    expect(nextDrivingState(true, 0)).toBe(false);
  });
  it('without speed data keeps the state', () => {
    expect(nextDrivingState(true, null)).toBe(true);
    expect(nextDrivingState(false, null)).toBe(false);
  });
});

describe('isDrivingRestricted (SPEC 0060)', () => {
  it.each([
    [false, false, false],
    [false, true, false],
    [true, false, true],
    [true, true, false]
  ])('driving=%s copilot=%s -> restricted=%s', (driving, copilot, expected) => {
    expect(isDrivingRestricted(driving, copilot)).toBe(expected);
  });
});
