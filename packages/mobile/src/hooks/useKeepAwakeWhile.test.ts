const mockActivate = jest.fn(async (..._a: unknown[]) => undefined);
const mockDeactivate = jest.fn();
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (...a: unknown[]) => mockActivate(...a),
  deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...a)
}));

import { renderHook } from '@testing-library/react-native';
import { useKeepAwakeWhile } from './useKeepAwakeWhile';

beforeEach(() => {
  mockActivate.mockClear();
  mockDeactivate.mockClear();
});

describe('useKeepAwakeWhile', () => {
  it('does nothing while inactive', () => {
    renderHook(() => useKeepAwakeWhile(false, 'live'));
    expect(mockActivate).not.toHaveBeenCalled();
    expect(mockDeactivate).not.toHaveBeenCalled();
  });

  it('activates when it turns active and releases when it turns inactive', () => {
    const { rerender } = renderHook(({ on }: { on: boolean }) => useKeepAwakeWhile(on, 'live'), { initialProps: { on: false } });
    rerender({ on: true });
    expect(mockActivate).toHaveBeenCalledWith('live');
    rerender({ on: false });
    expect(mockDeactivate).toHaveBeenCalledWith('live');
  });

  it('releases on unmount', () => {
    const { unmount } = renderHook(() => useKeepAwakeWhile(true, 'live'));
    unmount();
    expect(mockDeactivate).toHaveBeenCalledWith('live');
  });

  it('a failing activation does not throw', async () => {
    mockActivate.mockRejectedValueOnce(new Error('no activity'));
    expect(() => renderHook(() => useKeepAwakeWhile(true, 'live'))).not.toThrow();
    await Promise.resolve();
  });
});
