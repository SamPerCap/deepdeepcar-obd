import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { CopilotToggle } from './CopilotToggle';
import { useCopilotStore } from '@/store/copilot_store';
import { useDrivingStore } from '@/store/driving_store';

beforeEach(() => {
  useCopilotStore.setState({ enabled: false });
  useDrivingStore.getState().reset();
});

describe('CopilotToggle (SPEC 0060)', () => {
  it('without `always` is hidden while stopped', () => {
    render(<CopilotToggle />);
    expect(screen.queryByTestId('copilot-toggle')).toBeNull();
  });

  it('while driving shows the button with the passenger warning and toggles the mode', () => {
    act(() => useDrivingStore.getState().updateSpeed(50));
    render(<CopilotToggle />);
    const button = screen.getByTestId('copilot-toggle');
    expect(button.props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByText('Activar modo copiloto')).toBeTruthy();
    expect(screen.getByTestId('copilot-toggle-warning').props.children).toMatch(/pasajero/);
    fireEvent.press(button);
    expect(useCopilotStore.getState().enabled).toBe(true);
    expect(screen.getByText('Modo copiloto activo · Desactivar')).toBeTruthy();
    expect(screen.getByTestId('copilot-toggle').props.accessibilityState).toMatchObject({ checked: true });
    fireEvent.press(screen.getByTestId('copilot-toggle'));
    expect(useCopilotStore.getState().enabled).toBe(false);
  });

  it('with `always` shows while stopped', () => {
    render(<CopilotToggle always />);
    expect(screen.getByTestId('copilot-toggle')).toBeTruthy();
  });
});
