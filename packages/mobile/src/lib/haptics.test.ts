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

describe('haptics (auditoría UI 2026-12, #8)', () => {
  beforeEach(() => notify.mockClear());

  it('éxito y error usan la notificación correspondiente', () => {
    hapticSuccess();
    hapticError();
    expect(notify.mock.calls).toEqual([['success'], ['error']]);
  });

  it('nunca lanza aunque el módulo nativo falle', () => {
    notify.mockImplementationOnce(() => { throw new Error('sin módulo'); });
    expect(() => hapticSuccess()).not.toThrow();
    notify.mockImplementationOnce(() => Promise.reject(new Error('x')));
    expect(() => hapticError()).not.toThrow();
  });

  it('useAsyncAction: una vibración de éxito al llegar el resultado', async () => {
    const { result } = renderHook(() => useAsyncAction('t', () => Promise.resolve(1)));
    act(() => result.current.trigger());
    await waitFor(() => expect(result.current.result).toBe(1));
    expect(notify.mock.calls).toEqual([['success']]);
  });

  it('useAsyncAction: una vibración de error si falla', async () => {
    const { result } = renderHook(() => useAsyncAction('t', () => Promise.reject(new Error('fallo'))));
    act(() => result.current.trigger());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(notify.mock.calls).toEqual([['error']]);
  });

  it('useAsyncAction: sin vibración si la pantalla ya se cerró', async () => {
    let resolve: (v: number) => void = () => undefined;
    const { result, unmount } = renderHook(() => useAsyncAction('t', () => new Promise<number>((r) => { resolve = r; })));
    act(() => result.current.trigger());
    unmount();
    await act(async () => { resolve(1); await Promise.resolve(); });
    expect(notify).not.toHaveBeenCalled();
  });
});
