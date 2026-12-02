import { useDrivingStore } from './driving_store';

beforeEach(() => useDrivingStore.getState().reset());

describe('driving_store (P1-17)', () => {
  it('entra en marcha y sale al parar, con histéresis', () => {
    const s = useDrivingStore.getState();
    s.updateSpeed(30);
    expect(useDrivingStore.getState().driving).toBe(true);
    s.updateSpeed(3);
    expect(useDrivingStore.getState().driving).toBe(true);
    s.updateSpeed(0);
    expect(useDrivingStore.getState().driving).toBe(false);
  });
  it('reset al desconectar', () => {
    useDrivingStore.getState().updateSpeed(50);
    useDrivingStore.getState().reset();
    expect(useDrivingStore.getState()).toMatchObject({ driving: false, speedKmh: null });
  });
});
