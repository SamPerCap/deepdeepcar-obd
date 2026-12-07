/** SPEC 0074: shared «Fijar en En vivo» store and its hook. */
const mockLoad = jest.fn();
const mockSave = jest.fn(async (_pins: unknown) => undefined);
jest.mock('@/services/live_pins_repository', () => ({
  loadLivePins: () => mockLoad(),
  saveLivePins: (p: unknown) => mockSave(p)
}));

import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useLivePinsStore, resetLivePinsStoreForTests } from '@/store/live_pins_store';
import { useLivePins } from '@/hooks/useLivePins';

beforeEach(() => {
  resetLivePinsStoreForTests();
  mockLoad.mockReset();
  mockSave.mockClear();
});

describe('useLivePinsStore', () => {
  it('a pin before hydration waits for the stored list instead of overwriting it', async () => {
    mockLoad.mockResolvedValue({ large: ['PID:0C'], small: ['PID:05'], persisted: true });
    useLivePinsStore.getState().pin('PID:42', 'small');
    await useLivePinsStore.getState().hydrate();
    await new Promise((r) => setImmediate(r));
    expect(useLivePinsStore.getState()).toMatchObject({ large: ['PID:0C'], small: ['PID:05', 'PID:42'] });
    expect(mockSave).toHaveBeenLastCalledWith({ large: ['PID:0C'], small: ['PID:05', 'PID:42'] });
  });

  it('a failed load keeps changes in memory and never saves over the stored pins', async () => {
    mockLoad.mockResolvedValue({ large: ['PID:0C'], small: [], persisted: false });
    await useLivePinsStore.getState().hydrate();
    useLivePinsStore.getState().pin('PID:05', 'small');
    expect(useLivePinsStore.getState().small).toEqual(['PID:05']);
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('concurrent hydrations load once', async () => {
    mockLoad.mockResolvedValue({ large: [], small: [], persisted: true });
    await Promise.all([useLivePinsStore.getState().hydrate(), useLivePinsStore.getState().hydrate()]);
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it('large is refused at 3 (no save); unpin persists; unpin of an unknown ref is silent', async () => {
    mockLoad.mockResolvedValue({ large: ['PID:0C', 'PID:05', 'PID:0D'], small: ['PID:42'], persisted: true });
    await useLivePinsStore.getState().hydrate();
    expect(useLivePinsStore.getState().pin('PID:42', 'large')).toBe(false);
    expect(mockSave).not.toHaveBeenCalled();
    useLivePinsStore.getState().unpin('PID:0D');
    expect(mockSave).toHaveBeenLastCalledWith({ large: ['PID:0C', 'PID:05'], small: ['PID:42'] });
    expect(useLivePinsStore.getState().pin('PID:42', 'large')).toBe(true);
    mockSave.mockClear();
    useLivePinsStore.getState().unpin('PID:99');
    expect(mockSave).not.toHaveBeenCalled();
  });
});

describe('toggleSmall before hydration', () => {
  it('decides on the stored lists, not on the defaults', async () => {
    mockLoad.mockResolvedValue({ large: [], small: [], persisted: true });
    useLivePinsStore.getState().toggleSmall('PID:0C'); // PID:0C is a default large pin before the load
    await useLivePinsStore.getState().hydrate();
    await new Promise((r) => setImmediate(r));
    expect(useLivePinsStore.getState().small).toEqual(['PID:0C']);
  });
});

describe('useLivePins', () => {
  it('hydrates on mount; toggleSmall pins small, then unpins at any size; sizeOf follows', async () => {
    mockLoad.mockResolvedValue({ large: ['PID:0C'], small: [], persisted: true });
    const { result } = renderHook(() => useLivePins());
    await waitFor(() => expect(result.current.large).toEqual(['PID:0C']));
    act(() => result.current.toggleSmall('PID:05'));
    expect(result.current.sizeOf('PID:05')).toBe('small');
    act(() => result.current.toggleSmall('PID:0C'));
    expect(result.current.sizeOf('PID:0C')).toBeUndefined();
    act(() => result.current.toggleSmall('PID:05'));
    expect(result.current.small).toEqual([]);
  });
});
