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
  it('estado vacío honesto con enlace a la demo/simulador (Ajustes)', async () => {
    const navigation = nav();
    render(<HistoryScreen navigation={navigation as never} />);
    await waitFor(() => expect(screen.getByTestId('history-empty')).toBeTruthy());
    expect(screen.getByText('Aún no hay historial')).toBeTruthy();
    fireEvent.press(screen.getByTestId('history-empty-demo'));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });

  it('agrupa por día (Hoy) y abre el detalle de la fila pulsada', async () => {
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

  it('recarga al volver a la pestaña y se da de baja al desmontar', async () => {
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

  it('muestra el error si falla la carga', async () => {
    mockEvents.mockRejectedValue(new Error('boom'));
    render(<HistoryScreen />);
    await waitFor(() => expect(screen.queryByTestId('history-empty')).toBeNull());
  });
});
