import { nextDrivingState, DRIVING_ENTER_KMH, DRIVING_EXIT_KMH } from './driving_mode';

describe('driving_mode (P1-17)', () => {
  it('entra por encima de 5 km/h', () => {
    expect(nextDrivingState(false, DRIVING_ENTER_KMH)).toBe(false);
    expect(nextDrivingState(false, 6)).toBe(true);
  });
  it('histéresis: no sale hasta casi parado', () => {
    expect(nextDrivingState(true, 3)).toBe(true);
    expect(nextDrivingState(true, DRIVING_EXIT_KMH)).toBe(false);
    expect(nextDrivingState(true, 0)).toBe(false);
  });
  it('sin dato de velocidad conserva el estado', () => {
    expect(nextDrivingState(true, null)).toBe(true);
    expect(nextDrivingState(false, null)).toBe(false);
  });
});
