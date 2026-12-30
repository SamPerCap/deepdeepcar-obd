/**
 * ThemedDialog — pop-up using the Revlink design system (not the native Alert,
 * which would use the OS theme). Verifies the theme (color tokens per variant) and
 * the show/close cycle.
 */
import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { ThemedDialog } from './ThemedDialog';
import { useDrivingStore } from '@/store/driving_store';
import { colors } from '@/theme/tokens';

describe('ThemedDialog', () => {
  it('SPEC 0088: hides under the driving lock and comes back', () => {
    render(<ThemedDialog visible title="t" message="m" onClose={jest.fn()} />);
    act(() => useDrivingStore.setState({ driving: true }));
    expect(screen.queryByTestId('themed-dialog')).toBeNull();
    act(() => useDrivingStore.setState({ driving: false }));
    expect(screen.getByTestId('themed-dialog')).toBeTruthy();
  });

  it('renders nothing when visible is false', () => {
    render(<ThemedDialog visible={false} title="T" message="M" onClose={jest.fn()} />);
    expect(screen.queryByTestId('themed-dialog')).toBeNull();
  });

  it('shows title and message when visible', () => {
    render(<ThemedDialog visible variant="success" title="Conexión correcta" message="Conectado a Vgate" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveTextContent('Conexión correcta');
    expect(screen.getByTestId('themed-dialog-message')).toHaveTextContent('Conectado a Vgate');
  });

  it('uses the theme success color (not an OS hex) in the success variant', () => {
    render(<ThemedDialog visible variant="success" title="OK" message="M" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveStyle({ color: colors.success });
  });

  it('uses the theme danger color in the error variant', () => {
    render(<ThemedDialog visible variant="error" title="Error" message="M" onClose={jest.fn()} />);
    expect(screen.getByTestId('themed-dialog-title')).toHaveStyle({ color: colors.danger });
  });

  it('calls onClose when the confirm button is pressed', () => {
    const onClose = jest.fn();
    render(<ThemedDialog visible title="T" message="M" onClose={onClose} />);
    fireEvent.press(screen.getByTestId('themed-dialog-confirm'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not use colors from the old scaffold palette', () => {
    const { toJSON } = render(<ThemedDialog visible variant="error" title="T" message="M" onClose={jest.fn()} />);
    const rendered = JSON.stringify(toJSON());
    for (const hex of ['#2f6fed', '#c62828', '#666', '#eee']) {
      expect(rendered).not.toContain(hex);
    }
  });
});
