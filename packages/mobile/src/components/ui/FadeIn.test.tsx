import React from 'react';
import { AccessibilityInfo, Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';
import { FadeIn } from './FadeIn';

const hasTransform = (style: unknown): boolean =>
  ([style].flat(Infinity) as Array<Record<string, unknown> | undefined>).some((s) => s && 'transform' in s);

describe('FadeIn (auditoría UI 2026-12, #5/#6)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('monta el contenido y entra con desplazamiento', () => {
    render(<FadeIn testID="f"><Text>hola</Text></FadeIn>);
    expect(screen.getByText('hola')).toBeTruthy();
    expect(hasTransform(screen.getByTestId('f').props.style)).toBe(true);
  });

  it('con «Quitar animaciones» solo opacidad, sin desplazamiento', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(<FadeIn testID="f" />);
    await act(async () => { await Promise.resolve(); });
    expect(hasTransform(screen.getByTestId('f').props.style)).toBe(false);
  });

  it('desmontar a mitad no deja la animación viva', () => {
    const { unmount } = render(<FadeIn testID="f" />);
    expect(() => unmount()).not.toThrow();
  });
});
