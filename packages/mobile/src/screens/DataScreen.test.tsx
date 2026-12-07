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
jest.mock('@/components/DrivingPanel', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return { DrivingPanel: () => R.createElement(Text, { testID: 'driving-panel' }, 'driving') };
});
jest.mock('@/screens/HistoryScreen', () => {
  const R = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  return { HistoryScreen: () => R.createElement(Text, { testID: 'history-screen' }, 'history') };
});

import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { act } from '@testing-library/react-native';
import { DataScreen, DATA_SEGMENTS } from './DataScreen';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';

const route = (params?: Record<string, unknown>) => ({ key: 'e', name: 'Explorer', params }) as never;

beforeEach(() => mockExplorerUnmount.mockReset());

describe('DataScreen (SPEC 0072, AC4/AC5)', () => {
  it('SPEC 0073: segments in order Sensores, Historial (one sensor list)', () => {
    expect(DATA_SEGMENTS.map((s) => s.label)).toEqual(['Sensores', 'Historial']);
  });

  it('defaults to Sensores and passes the filter param down', () => {
    render(<DataScreen route={route({ filter: 'protected' })} />);
    expect(screen.getByTestId('explorer-screen').props.children).toBe('filter:protected');
    expect(screen.queryByTestId('driving-panel')).toBeNull();
  });

  it('segment history renders only History', () => {
    render(<DataScreen route={route({ segment: 'history' })} />);
    expect(screen.getByTestId('history-screen')).toBeTruthy();
    expect(screen.queryByTestId('explorer-screen')).toBeNull();
  });

  it('SPEC 0073 AC2: while driving Sensores shows the driving view; co-pilot brings the list back', () => {
    act(() => useDrivingStore.getState().updateSpeed(60));
    try {
      const view = render(<DataScreen route={route()} />);
      expect(screen.getByTestId('driving-panel')).toBeTruthy();
      expect(screen.queryByTestId('explorer-screen')).toBeNull();
      act(() => useCopilotStore.setState({ enabled: true }));
      view.rerender(<DataScreen route={route()} />);
      expect(screen.getByTestId('explorer-screen')).toBeTruthy();
    } finally {
      act(() => {
        useDrivingStore.getState().reset();
        useCopilotStore.setState({ enabled: false });
      });
    }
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
    view.rerender(<DataScreen route={route({ segment: 'history' })} />);
    expect(screen.getByTestId('history-screen')).toBeTruthy();
  });

});
