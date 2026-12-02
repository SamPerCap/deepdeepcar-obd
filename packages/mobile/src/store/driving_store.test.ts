import { useDrivingStore } from './driving_store';

beforeEach(() => useDrivingStore.getState().reset());

describe('driving_store (P1-17)', () => {
  it('starts driving and stops when halted, with hysteresis', () => {
    const s = useDrivingStore.getState();
    s.updateSpeed(30);
    expect(useDrivingStore.getState().driving).toBe(true);
    s.updateSpeed(3);
    expect(useDrivingStore.getState().driving).toBe(true);
    s.updateSpeed(0);
    expect(useDrivingStore.getState().driving).toBe(false);
  });
  it('resets on disconnect', () => {
    useDrivingStore.getState().updateSpeed(50);
    useDrivingStore.getState().reset();
    expect(useDrivingStore.getState()).toMatchObject({ driving: false, speedKmh: null });
  });
});
