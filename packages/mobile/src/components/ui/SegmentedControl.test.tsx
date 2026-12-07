import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { SegmentedControl } from './SegmentedControl';
import { touch } from '@/theme/tokens';

const SEGMENTS = [
  { key: 'sensors', label: 'Sensores' },
  { key: 'history', label: 'Historial' },
] as const;

describe('SegmentedControl (SPEC 0072, AC2)', () => {
  it('renders every label, marks the selected one and reports presses by key', () => {
    const onChange = jest.fn();
    render(<SegmentedControl testID="seg" segments={SEGMENTS} value="sensors" onChange={onChange} />);
    expect(screen.getByText('Sensores')).toBeTruthy();
    expect(screen.getByText('Historial')).toBeTruthy();
    expect(screen.getByTestId('seg').props.accessibilityRole).toBe('tablist');
    expect(screen.getByTestId('seg-sensors').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId('seg-history').props.accessibilityState.selected).toBe(false);
    fireEvent.press(screen.getByTestId('seg-history'));
    expect(onChange).toHaveBeenCalledWith('history');
    fireEvent.press(screen.getByTestId('seg-sensors'));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('every item is at least a touch target high', () => {
    render(<SegmentedControl testID="seg" segments={SEGMENTS} value="sensors" onChange={jest.fn()} />);
    for (const s of SEGMENTS) {
      const style = StyleSheet.flatten(screen.getByTestId(`seg-${s.key}`).props.style);
      expect(style.minHeight).toBeGreaterThanOrEqual(touch.minTarget);
    }
  });
});
