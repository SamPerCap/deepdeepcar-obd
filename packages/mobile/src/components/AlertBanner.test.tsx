/**
 * SPEC 0027 (contract §4, §6.4) — AlertBanner retheme (CA4). No dedicated test
 * file existed before this SPEC. Background moves from hardcoded
 * '#f59e0b'/'#c62828' to `colors.warn`/`colors.danger`; text color moves to
 * `colors.bg` (contract §0.1, contrast decision — text over the bright
 * warn/danger backgrounds reads best in dark text, not white/fg). Props and
 * behavior (`visible`, `message`, `severity`, returns null when hidden) are
 * unchanged — no mocks required, purely presentational.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { colors } from '@/theme/tokens';
import { AlertBanner } from './AlertBanner';

describe('AlertBanner (SPEC 0027 — Revlink theming, CA4)', () => {
  it('uses colors.warn for severity="Warning"', () => {
    render(<AlertBanner visible message="x" severity="Warning" />);
    expect(screen.getByTestId('alert-banner')).toHaveStyle({ backgroundColor: colors.warn });
  });

  it('uses colors.danger for severity="Error"', () => {
    render(<AlertBanner visible message="x" severity="Error" />);
    expect(screen.getByTestId('alert-banner')).toHaveStyle({ backgroundColor: colors.danger });
  });

  it('uses colors.danger for the default severity (omitted)', () => {
    render(<AlertBanner visible message="x" />);
    expect(screen.getByTestId('alert-banner')).toHaveStyle({ backgroundColor: colors.danger });
  });

  it('renders nothing when visible is false', () => {
    render(<AlertBanner visible={false} message="x" severity="Warning" />);
    expect(screen.queryByTestId('alert-banner')).toBeNull();
  });

  it('themes the message text with colors.bg (contrast decision, contract §0.1)', () => {
    render(<AlertBanner visible message="x" severity="Warning" />);
    expect(screen.getByText('x')).toHaveStyle({ color: colors.bg });
  });
});
