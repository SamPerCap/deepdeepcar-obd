/** SPEC 0077 — Ajustes with at most 4 groups (R2); discovery, sweep and code list live elsewhere. */
jest.mock('@/components/RecordingSettingsSection', () => ({ RecordingSettingsSection: () => null }));
jest.mock('@/components/VoltageProfileSection', () => ({ VoltageProfileSection: () => null }));

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SettingsScreen } from './SettingsScreen';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';

type Nav = NonNullable<React.ComponentProps<typeof SettingsScreen>>['navigation'];

describe('SettingsScreen (SPEC 0077)', () => {
  it('at most 4 section headers, in order', () => {
    render(<SettingsScreen />);
    const headers = screen.getAllByTestId(/^settings-group-/).map((n) => n.props.testID);
    expect(headers).toEqual(['settings-group-connection', 'settings-group-car', 'settings-group-recording', 'settings-group-developer']);
    expect(headers.length).toBeLessThanOrEqual(4);
  });

  it('no discovery, sweep or code list on this screen', () => {
    render(<SettingsScreen />);
    expect(screen.queryByText('Detectar sensores de mi coche')).toBeNull();
    expect(screen.queryByTestId('did-sweep')).toBeNull();
    expect(screen.queryByTestId('settings-advanced-toggle')).toBeNull();
    expect(screen.queryByTestId('settings-results-list')).toBeNull();
  });

  it('Dispositivos on top; Registros, Diagnóstico BLE and the engine code list under a folded «Desarrollador»', () => {
    const navigate = jest.fn();
    render(<SettingsScreen navigation={{ navigate } as unknown as Nav} />);
    fireEvent.press(screen.getByTestId('settings-open-devices'));
    expect(screen.queryByTestId('settings-open-logs')).toBeNull();
    fireEvent.press(screen.getByTestId('settings-developer'));
    fireEvent.press(screen.getByTestId('settings-open-logs'));
    fireEvent.press(screen.getByTestId('settings-open-diagnostic'));
    fireEvent.press(screen.getByTestId('settings-open-engine-codes'));
    expect(navigate.mock.calls).toEqual([['Devices'], ['Logs'], ['Diagnostic'], ['EngineCodes']]);
  });

  it('SPEC 0060: the co-pilot toggle is always visible, also while driving', () => {
    useCopilotStore.setState({ enabled: false });
    render(<SettingsScreen />);
    act(() => useDrivingStore.getState().updateSpeed(50));
    expect(screen.getByTestId('settings-copilot')).toBeTruthy();
    act(() => {
      useDrivingStore.getState().reset();
      useCopilotStore.setState({ enabled: false });
    });
  });
});
