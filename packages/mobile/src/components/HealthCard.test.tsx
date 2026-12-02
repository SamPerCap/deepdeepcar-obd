/**
 * SPEC 0025 — HealthCard (RF5/CA4): battery voltage / coolant temperature
 * have no real DID yet, so HomeScreen always renders these in the permanent
 * `nodata` state — never a fabricated number.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { HealthCard, HEALTH_STATUS_LABELS, HEALTH_STATUS_COLORS, HEALTH_STATUS_ICONS } from './HealthCard';
import type { HealthState } from './HealthCard';

describe('HealthCard (SPEC 0025 — CA4, nodata)', () => {
  it('shows "—" as the value, never a number, in the nodata state', () => {
    render(<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" />);

    expect(screen.getByTestId('hc-value').props.children).toBe('—');
  });

  it('shows the "No disponible" status chip in the nodata state', () => {
    render(<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" />);

    expect(screen.getByTestId('hc-status').props.children).toBe('? No disponible');
  });

  it('renders an empty (0%) bar fill in the nodata state, even if a fraction is passed', () => {
    render(<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" fraction={0.8} />);

    expect(screen.getByTestId('hc-bar-fill')).toHaveStyle({ width: '0%' });
  });

  it('hides the unit in the nodata state', () => {
    render(<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" />);

    expect(screen.queryByText('V')).toBeNull();
  });

  it('defaults to the nodata state and a zero-width bar when `state`/`fraction` are omitted', () => {
    render(<HealthCard testID="hc" label="Voltaje de batería" unit="V" />);

    expect(screen.getByTestId('hc-value').props.children).toBe('—');
    expect(screen.getByTestId('hc-status').props.children).toBe('? No disponible');
    expect(screen.getByTestId('hc-bar-fill')).toHaveStyle({ width: '0%' });
  });

  it('renders the exact label text passed in', () => {
    render(<HealthCard testID="hc" label="Temperatura del refrigerante" state="nodata" />);

    expect(screen.getByText('Temperatura del refrigerante')).toBeTruthy();
  });

  describe('non-nodata states (future parametrization; also exercises coverage for the other branches)', () => {
    const cases: ReadonlyArray<{
      state: Exclude<HealthState, 'nodata'>;
      value: string;
      unit: string;
      fraction: number;
    }> = [
      { state: 'ok', value: '12.4', unit: 'V', fraction: 0.8 },
      { state: 'warn', value: '10.9', unit: 'V', fraction: 0.4 },
      { state: 'danger', value: '9.5', unit: 'V', fraction: 0.1 }
    ];

    it.each(cases)('shows the real value/status/bar for state=$state', ({ state, value, unit, fraction }) => {
      render(
        <HealthCard testID="hc" label="Voltaje de batería" value={value} unit={unit} state={state} fraction={fraction} />
      );

      expect(screen.getByTestId('hc-value').props.children).toBe(value);
      expect(screen.getByTestId('hc-status').props.children).toBe(`${HEALTH_STATUS_ICONS[state]} ${HEALTH_STATUS_LABELS[state]}`);
      expect(screen.getByTestId('hc-status')).toHaveStyle({ color: HEALTH_STATUS_COLORS[state] });
      expect(screen.getByTestId('hc-bar-fill')).toHaveStyle({ width: `${fraction * 100}%` });
      expect(screen.getByText(unit)).toBeTruthy();
    });
  });
});
