/**
 * SPEC 0008 — BooleanIndicator smoke suite (CA5).
 *
 * Pure presentational: value !== 0 -> 'ON', value === 0 or NaN -> 'OFF'.
 *
 * SPEC 0026 (§10, §10.1, RF7) — retheme assertions: ON badge '#2e7d32' ->
 * colors.success, OFF badge '#9e9e9e' -> colors.muted, label '#333' ->
 * colors.fg, state text '#fff' -> colors.bg.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { BooleanIndicator } from './BooleanIndicator';
import { colors } from '@/theme/tokens';

describe('BooleanIndicator (CA5)', () => {
  it('shows "ON" when value is 1', () => {
    render(<BooleanIndicator value={1} />);
    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('ON');
  });

  it('shows "OFF" when value is 0', () => {
    render(<BooleanIndicator value={0} />);
    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('OFF');
  });

  it('shows "—" (no data) when value is null — does not assert OFF when disconnected', () => {
    render(<BooleanIndicator value={null} />);
    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('—');
  });

  it('shows "—" (sin dato) when value is NaN', () => {
    render(<BooleanIndicator value={NaN} />);
    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('—');
  });
});

describe('BooleanIndicator (SPEC 0026 RF7 — retheme)', () => {
  it('does not render any old-palette hex color (#2e7d32, #9e9e9e, #333, #fff)', () => {
    const { toJSON } = render(<BooleanIndicator value={1} label="Estado" />);
    const rendered = JSON.stringify(toJSON());

    for (const hex of ['#2e7d32', '#9e9e9e', '#333', '#fff']) {
      expect(rendered).not.toContain(hex);
    }
  });

  it('uses colors.success for the ON badge', () => {
    const { toJSON } = render(<BooleanIndicator value={1} />);
    expect(JSON.stringify(toJSON())).toContain(colors.success);
  });

  it('uses colors.muted for the OFF badge', () => {
    const { toJSON } = render(<BooleanIndicator value={0} />);
    expect(JSON.stringify(toJSON())).toContain(colors.muted);
  });
});
