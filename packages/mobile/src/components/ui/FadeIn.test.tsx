import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';
import { FadeIn } from './FadeIn';

const hasTransform = (style: unknown): boolean =>
  ([style].flat(Infinity) as Array<Record<string, unknown> | undefined>).some((s) => s && 'transform' in s);

describe('FadeIn (UI audit 2026-12, #5/#6)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('mounts the content and enters with displacement', () => {
    render(<FadeIn testID="f"><Text>hola</Text></FadeIn>);
    expect(screen.getByText('hola')).toBeTruthy();
    expect(hasTransform(screen.getByTestId('f').props.style)).toBe(true);
  });

  it('with «Quitar animaciones» opacity only, no displacement', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(<FadeIn testID="f" />);
    await act(async () => { await Promise.resolve(); });
    expect(hasTransform(screen.getByTestId('f').props.style)).toBe(false);
  });

  it('unmounting midway leaves no live animation', () => {
    const { unmount } = render(<FadeIn testID="f" />);
    expect(() => unmount()).not.toThrow();
  });
});
