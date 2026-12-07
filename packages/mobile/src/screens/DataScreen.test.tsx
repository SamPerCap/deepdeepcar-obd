/** SPEC 0072 — «Datos» tab: segments Sensores / En vivo / Historial, one mounted at a time. */
const mockExplorerUnmount = jest.fn();
jest.mock('@/screens/ExplorerScreen', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    ExplorerScreen: (p: { route?: { params?: { filter?: string } } }) => {
      R.useEffect(() => () => mockExplorerUnmount(), []);
      return R.createElement(Text, { testID: 'explorer-screen' }, `filter:${p.route?.params?.filter ?? 'none'}`);
    },
  };
});
jest.mock('@/screens/TelemetryAdvancedScreen', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return {
    TelemetryAdvancedScreen: (p: { onOpenSensors?: () => void }) =>
      R.createElement(Text, { testID: 'telemetry-advanced-screen', onPress: p.onOpenSensors }, 'live'),
  };
});
jest.mock('@/screens/HistoryScreen', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return { HistoryScreen: () => R.createElement(Text, { testID: 'history-screen' }, 'history') };
});

import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { DataScreen, DATA_SEGMENTS } from './DataScreen';

const route = (params?: Record<string, unknown>) => ({ key: 'e', name: 'Explorer', params }) as never;

beforeEach(() => mockExplorerUnmount.mockReset());

describe('DataScreen (SPEC 0072, AC4/AC5)', () => {
  it('segments in order Sensores, En vivo, Historial', () => {
    expect(DATA_SEGMENTS.map((s) => s.label)).toEqual(['Sensores', 'En vivo', 'Historial']);
  });

  it('defaults to Sensores and passes the filter param down', () => {
    render(<DataScreen route={route({ filter: 'protected' })} />);
    expect(screen.getByTestId('explorer-screen').props.children).toBe('filter:protected');
    expect(screen.queryByTestId('telemetry-advanced-screen')).toBeNull();
  });

  it('segment live renders only the En vivo list; history only History', () => {
    const live = render(<DataScreen route={route({ segment: 'live' })} />);
    expect(live.getByTestId('telemetry-advanced-screen')).toBeTruthy();
    expect(live.queryByTestId('explorer-screen')).toBeNull();
    live.unmount();
    render(<DataScreen route={route({ segment: 'history' })} />);
    expect(screen.getByTestId('history-screen')).toBeTruthy();
    expect(screen.queryByTestId('explorer-screen')).toBeNull();
  });

  it('AC5: switching from Sensores to Historial unmounts Sensores and writes the param', () => {
    const setParams = jest.fn();
    render(<DataScreen navigation={{ setParams } as never} route={route()} />);
    expect(screen.getByTestId('explorer-screen')).toBeTruthy();
    fireEvent.press(screen.getByTestId('data-segment-history'));
    expect(setParams).toHaveBeenCalledWith({ segment: 'history' });
    expect(mockExplorerUnmount).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('explorer-screen')).toBeNull();
    expect(screen.getByTestId('history-screen')).toBeTruthy();
  });

  it('a deep link arriving while mounted switches the segment', () => {
    const view = render(<DataScreen route={route()} />);
    view.rerender(<DataScreen route={route({ segment: 'live' })} />);
    expect(screen.getByTestId('telemetry-advanced-screen')).toBeTruthy();
  });

  it('the En vivo list «Ver todos los sensores» link switches to Sensores', () => {
    render(<DataScreen route={route({ segment: 'live' })} />);
    fireEvent.press(screen.getByTestId('telemetry-advanced-screen'));
    expect(screen.getByTestId('explorer-screen')).toBeTruthy();
  });
});
