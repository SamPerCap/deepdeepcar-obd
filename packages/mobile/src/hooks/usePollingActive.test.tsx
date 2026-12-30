import React from 'react';
import { AppState } from 'react-native';
import { renderHook, act } from '@testing-library/react-native';
import { NavigationContext } from '@react-navigation/native';
import { usePollingActive } from './usePollingActive';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';

type Listener = () => void;
function fakeNavigation(initiallyFocused: boolean) {
  const listeners: Record<string, Listener[]> = { focus: [], blur: [] };
  let focused = initiallyFocused;
  return {
    isFocused: () => focused,
    addListener: (ev: 'focus' | 'blur', cb: Listener) => {
      listeners[ev].push(cb);
      return () => {
        listeners[ev] = listeners[ev].filter((l) => l !== cb);
      };
    },
    emit: (ev: 'focus' | 'blur') => {
      focused = ev === 'focus';
      listeners[ev].forEach((l) => l());
    },
    count: () => listeners.focus.length + listeners.blur.length
  };
}

let appListener: ((s: string) => void) | null = null;
const remove = jest.fn();
beforeEach(() => {
  appListener = null;
  remove.mockClear();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: (s: string) => void) => {
    appListener = cb;
    return { remove };
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

function wrapperFor(nav: ReturnType<typeof fakeNavigation>) {
  return ({ children }: { children: React.ReactNode }) => (
    <NavigationContext.Provider value={nav as never}>{children}</NavigationContext.Provider>
  );
}

describe('usePollingActive (R3)', () => {
  it('is true outside a navigator (standalone screen tests)', () => {
    const { result } = renderHook(() => usePollingActive());
    expect(result.current).toBe(true);
  });

  it('follows focus/blur of the screen', () => {
    const nav = fakeNavigation(true);
    const { result } = renderHook(() => usePollingActive(), { wrapper: wrapperFor(nav) });
    expect(result.current).toBe(true);
    act(() => nav.emit('blur'));
    expect(result.current).toBe(false);
    act(() => nav.emit('focus'));
    expect(result.current).toBe(true);
  });

  it('is false while the app is in the background', () => {
    const nav = fakeNavigation(true);
    const { result } = renderHook(() => usePollingActive(), { wrapper: wrapperFor(nav) });
    act(() => appListener?.('background'));
    expect(result.current).toBe(false);
    act(() => appListener?.('active'));
    expect(result.current).toBe(true);
  });

  it('SPEC 0088: is false under the driving lock, except for the panel drawn on it', () => {
    const under = renderHook(() => usePollingActive());
    const panel = renderHook(() => usePollingActive({ underLock: true }));
    act(() => useDrivingStore.setState({ driving: true }));
    expect(under.result.current).toBe(false);
    expect(panel.result.current).toBe(true);
    act(() => useCopilotStore.setState({ enabled: true }));
    expect(under.result.current).toBe(true);
    act(() => {
      useDrivingStore.setState({ driving: false });
      useCopilotStore.setState({ enabled: false });
    });
  });

  it('removes every listener on unmount (no leaks, §12)', () => {
    const nav = fakeNavigation(false);
    const { unmount } = renderHook(() => usePollingActive(), { wrapper: wrapperFor(nav) });
    expect(nav.count()).toBe(2);
    unmount();
    expect(nav.count()).toBe(0);
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
