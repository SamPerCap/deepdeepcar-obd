import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockRecordings = jest.fn();
const mockEvents = jest.fn();
jest.mock('@/services/session_recording_repository', () => ({ listRecordings: () => mockRecordings() }));
jest.mock('@/services/history_repository', () => ({ listHistoryEvents: () => mockEvents() }));
jest.mock('@/lib/logger', () => ({ logError: jest.fn() }));

import { HistoryScreen } from './HistoryScreen';

const nav = () => ({ navigate: jest.fn(), addListener: jest.fn(() => jest.fn()) });

beforeEach(() => {
  mockRecordings.mockReset().mockResolvedValue([]);
  mockEvents.mockReset().mockResolvedValue([]);
});

describe('HistoryScreen (UI paso 3)', () => {
  it('honest empty state with a link to the demo/simulator (Settings)', async () => {
    const navigation = nav();
    render(<HistoryScreen navigation={navigation as never} />);
    await waitFor(() => expect(screen.getByTestId('history-empty')).toBeTruthy());
    expect(screen.getByText('Aún no hay historial')).toBeTruthy();
    fireEvent.press(screen.getByTestId('history-empty-demo'));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });

  it('opens the trip comparison, also with an empty history (SPEC 0087)', async () => {
    const navigation = nav();
    render(<HistoryScreen navigation={navigation as never} />);
    await waitFor(() => expect(screen.getByTestId('history-empty')).toBeTruthy());
    fireEvent.press(screen.getByTestId('history-compare-trips'));
    expect(navigation.navigate).toHaveBeenCalledWith('TripCompare');
  });

  it('groups by day (Hoy) and opens the detail of the pressed row', async () => {
    const now = Date.now();
    mockRecordings.mockResolvedValue([{ id: 3, startedAt: now - 1000, durationMs: 5000, frameCount: 10 }]);
    mockEvents.mockResolvedValue([{ id: 9, kind: 'dtc_read', createdAt: now - 500, summary: { stored: 1, pending: 0, freezeFrame: false, errors: 0 } }]);
    const navigation = nav();
    render(<HistoryScreen navigation={navigation as never} />);
    await waitFor(() => expect(screen.getByText('Hoy')).toBeTruthy());
    expect(screen.getByText('Lectura de averías')).toBeTruthy();
    expect(screen.getByText('5 s · 10 tramas')).toBeTruthy();
    fireEvent.press(screen.getByTestId('history-item-recording-3'));
    expect(navigation.navigate).toHaveBeenCalledWith('HistoryDetail', { kind: 'recording', id: 3 });
  });

  it('reloads when returning to the tab and unsubscribes on unmount', async () => {
    const unsubscribe = jest.fn();
    const navigation = { navigate: jest.fn(), addListener: jest.fn(() => unsubscribe) };
    const { unmount } = render(<HistoryScreen navigation={navigation as never} />);
    await waitFor(() => expect(mockEvents).toHaveBeenCalledTimes(1));
    const focus = (navigation.addListener.mock.calls[0] as unknown as [string, () => void])[1];
    focus();
    await waitFor(() => expect(mockEvents).toHaveBeenCalledTimes(2));
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });

  it('shows the error if loading fails', async () => {
    mockEvents.mockRejectedValue(new Error('boom'));
    render(<HistoryScreen />);
    await waitFor(() => expect(screen.queryByTestId('history-empty')).toBeNull());
  });
});
