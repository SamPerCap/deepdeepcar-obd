import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { EmptyState } from './EmptyState';
import { colors, touch } from '@/theme/tokens';

describe('EmptyState (auditoría UI 2026-12, #9)', () => {
  it('título como cabecera, párrafos y acción con área táctil', () => {
    const onPress = jest.fn();
    render(<EmptyState testID="e" icon="time-outline" title="Vacío" body={['Uno', 'Dos']} action={{ testID: 'a', label: 'Ir', onPress }} />);
    expect(screen.getByText('Vacío').props.accessibilityRole).toBe('header');
    expect(screen.getByText('Uno')).toBeTruthy();
    expect(screen.getByText('Dos')).toBeTruthy();
    fireEvent.press(screen.getByTestId('a'));
    expect(onPress).toHaveBeenCalled();
    expect(screen.getByTestId('a')).toHaveStyle({ minHeight: touch.minTarget });
  });

  it('compacto: una línea discreta sin acción', () => {
    render(<EmptyState testID="e" compact icon="bluetooth-outline" title="Nada aún" />);
    expect(screen.getByText('Nada aún')).toHaveStyle({ color: colors.muted });
    expect(screen.queryByRole('button')).toBeNull();
  });
});
