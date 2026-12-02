import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { PressableScale, PRESS_HIT_SLOP } from './PressableScale';

describe('PressableScale (UI audit 2026-12, #1/#3/#4)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('presses, with button role and default hitSlop', () => {
    const onPress = jest.fn();
    render(<PressableScale testID="p" onPress={onPress}><Text>Ok</Text></PressableScale>);
    const p = screen.getByTestId('p');
    fireEvent.press(p);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(p.props.accessibilityRole).toBe('button');
    expect(p.props.hitSlop).toBe(PRESS_HIT_SLOP);
  });

  it('respects explicit role and hitSlop and forwards pressIn/pressOut', () => {
    const onPressIn = jest.fn();
    const onPressOut = jest.fn();
    render(<PressableScale testID="p" accessibilityRole="tab" hitSlop={0} onPressIn={onPressIn} onPressOut={onPressOut} />);
    const p = screen.getByTestId('p');
    expect(p.props.accessibilityRole).toBe('tab');
    expect(p.props.hitSlop).toBe(0);
    fireEvent(p, 'pressIn');
    fireEvent(p, 'pressOut');
    expect(onPressIn).toHaveBeenCalled();
    expect(onPressOut).toHaveBeenCalled();
  });

  it('keeps the caller style', () => {
    render(<PressableScale testID="p" style={{ minHeight: 48 }} />);
    expect(screen.getByTestId('p')).toHaveStyle({ minHeight: 48 });
  });

  it('with «Quitar animaciones» does not scale, opacity only', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(<PressableScale testID="p" />);
    await act(async () => { await Promise.resolve(); });
    const flat = [screen.getByTestId('p').props.style].flat(Infinity) as Array<Record<string, unknown> | undefined>;
    expect(flat.some((s) => s && 'transform' in s)).toBe(false);
  });

  it('without the option, applies scale', () => {
    render(<PressableScale testID="p" />);
    const flat = [screen.getByTestId('p').props.style].flat(Infinity) as Array<Record<string, unknown> | undefined>;
    expect(flat.some((s) => s && 'transform' in s)).toBe(true);
  });
});
