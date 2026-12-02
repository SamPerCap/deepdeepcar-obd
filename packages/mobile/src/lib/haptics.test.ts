import * as Haptics from 'expo-haptics';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { hapticError, hapticSuccess } from './haptics';
import { useAsyncAction } from '@/hooks/useAsyncAction';

jest.mock('expo-haptics', () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
}));
jest.mock('@/lib/logger', () => ({ logError: jest.fn() }));

const notify = Haptics.notificationAsync as jest.Mock;

describe('haptics (UI audit 2026-12, #8)', () => {
  beforeEach(() => notify.mockClear());

  it('success and error use the matching notification', () => {
    hapticSuccess();
    hapticError();
    expect(notify.mock.calls).toEqual([['success'], ['error']]);
  });

  it('never throws even if the native module fails', () => {
    notify.mockImplementationOnce(() => { throw new Error('no module'); });
    expect(() => hapticSuccess()).not.toThrow();
    notify.mockImplementationOnce(() => Promise.reject(new Error('x')));
    expect(() => hapticError()).not.toThrow();
  });

  it('useAsyncAction: one success vibration when the result arrives', async () => {
    const { result } = renderHook(() => useAsyncAction('t', () => Promise.resolve(1)));
    act(() => result.current.trigger());
    await waitFor(() => expect(result.current.result).toBe(1));
    expect(notify.mock.calls).toEqual([['success']]);
  });

  it('useAsyncAction: one error vibration if it fails', async () => {
    const { result } = renderHook(() => useAsyncAction('t', () => Promise.reject(new Error('fallo'))));
    act(() => result.current.trigger());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(notify.mock.calls).toEqual([['error']]);
  });

  it('useAsyncAction: no vibration if the screen has already closed', async () => {
    let resolve: (v: number) => void = () => undefined;
    const { result, unmount } = renderHook(() => useAsyncAction('t', () => new Promise<number>((r) => { resolve = r; })));
    act(() => result.current.trigger());
    unmount();
    await act(async () => { resolve(1); await Promise.resolve(); });
    expect(notify).not.toHaveBeenCalled();
  });
});
