jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { InAppAlertBanner } from './InAppAlertBanner';
import { useAlertStore } from '@/store/alert_store';

beforeEach(() => useAlertStore.getState().clear());

describe('InAppAlertBanner (audit P1-18)', () => {
  it('with no alerts it draws nothing', () => {
    const { queryByTestId } = render(<InAppAlertBanner />);
    expect(queryByTestId('in-app-alert')).toBeNull();
  });

  it('shows the most severe one with word, what to do, and is dismissible', () => {
    act(() => {
      useAlertStore.getState().push({ id: 'coldHighRpm', level: 'info', measured: 4000, threshold: 3000, title: 'Motor frío', body: 'x' }, 1);
      useAlertStore.getState().push({ id: 'overheat', level: 'critical', measured: 118, threshold: 115, title: 'Motor sobrecalentado', body: 'y' }, 2);
    });
    const { getByTestId, getByText, queryByText } = render(<InAppAlertBanner />);
    expect(getByText('Motor sobrecalentado')).toBeTruthy();
    expect(getByTestId('in-app-alert-level').props.children.join('')).toMatch(/Peligro · 2 alertas/);
    expect(getByTestId('in-app-alert-advice').props.children).toMatch(/Para en cuanto sea seguro/);
    fireEvent.press(getByTestId('in-app-alert-dismiss'));
    expect(queryByText('Motor sobrecalentado')).toBeNull();
    expect(getByText('Motor frío')).toBeTruthy();
  });
});
