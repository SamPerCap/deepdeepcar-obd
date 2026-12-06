jest.mock('@/services/trip_service', () => ({
  IDLE_STOP_OPTIONS_MIN: [2, 5, 10],
  TripStartError: class TripStartError extends Error {},
  hydrateTripStore: jest.fn(async () => undefined),
  setTripIdleStopMin: jest.fn(async (min: number) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('@/store/trip_store').useTripStore.getState().setIdleStopMin(min);
  }),
  startTrip: jest.fn(async () => 1),
  stopTrip: jest.fn(async () => undefined)
}));
jest.mock('@/services/trip_export', () => ({ exportTrip: jest.fn(async () => undefined) }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { TripLogCard, tripStatusText } from './TripLogCard';
import { useDeviceStore } from '@/store/device_store';
import { useTripStore } from '@/store/trip_store';
import type { TripStatus } from '@/services/trip_logger';
import { TripStartError } from '@/services/trip_service';

const STATUS: TripStatus = { active: true, tripId: 3, startedAt: 1_000, samples: 3420, signals: 40, activeSignals: 38, rps: 8.74, reconnects: 1, endReason: null };

beforeEach(() => {
  useTripStore.setState({ status: null, lastTripId: null, idleStopMin: 5 });
  useDeviceStore.setState({ connectionStatus: 'disconnected' });
});

describe('tripStatusText (SPEC 0069)', () => {
  it('describes a running trip in Spanish', () => {
    expect(tripStatusText(STATUS, 1_000 + 754_000)).toBe('Grabando 12:34 · 38/40 señales · 8,7 lect/s · 3.420 muestras · 1 reconexión');
  });
  it('describes the last trip and why it stopped', () => {
    expect(tripStatusText({ ...STATUS, active: false, endReason: 'idle', reconnects: 2, rps: null }, 0)).toBe(
      'Último viaje parado solo: sin datos · 38/40 señales · 3.420 muestras · 2 reconexiones'
    );
    expect(tripStatusText(null, 0)).toBeNull();
  });
});

describe('TripLogCard (SPEC 0069 AC6)', () => {
  it('cannot start without a connection and says why', () => {
    const onStart = jest.fn(async () => 1);
    render(<TripLogCard onStart={onStart} />);
    expect(screen.getByText('Iniciar registro de viaje')).toBeTruthy();
    expect(screen.getByTestId('trip-log-needs-connection')).toBeTruthy();
    fireEvent.press(screen.getByTestId('trip-log-toggle'));
    expect(onStart).not.toHaveBeenCalled();
  });

  it('starts when connected and shows the start error from the service', async () => {
    useDeviceStore.setState({ connectionStatus: 'connected' });
    const onStart = jest.fn(async () => {
      throw new TripStartError('Primero detecta los sensores del coche en Ajustes.');
    });
    render(<TripLogCard onStart={onStart} />);
    fireEvent.press(screen.getByTestId('trip-log-toggle'));
    await waitFor(() => expect(screen.getByTestId('trip-log-error').props.children).toBe('Primero detecta los sensores del coche en Ajustes.'));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('while recording shows the status and stops; no settings or export meanwhile', async () => {
    useTripStore.setState({ status: STATUS, lastTripId: 3 });
    const onStop = jest.fn(async () => undefined);
    render(<TripLogCard onStop={onStop} />);
    expect(screen.getByText('Detener registro')).toBeTruthy();
    expect(screen.getByTestId('trip-log-status').props.children).toMatch(/^Grabando /);
    expect(screen.queryByTestId('trip-log-export')).toBeNull();
    expect(screen.queryByTestId('trip-log-idle-5')).toBeNull();
    fireEvent.press(screen.getByTestId('trip-log-toggle'));
    await waitFor(() => expect(onStop).toHaveBeenCalledTimes(1));
  });

  it('after a trip offers the export and the auto-stop period', async () => {
    useTripStore.setState({ status: { ...STATUS, active: false, endReason: 'user' }, lastTripId: 3 });
    const onExport = jest.fn(async () => undefined);
    render(<TripLogCard onExport={onExport} />);
    fireEvent.press(screen.getByTestId('trip-log-export'));
    await waitFor(() => expect(onExport).toHaveBeenCalledWith(3));
    expect(screen.getByTestId('trip-log-idle-5').props.accessibilityState).toMatchObject({ selected: true });
    await act(async () => {
      fireEvent.press(screen.getByTestId('trip-log-idle-10'));
    });
    expect(useTripStore.getState().idleStopMin).toBe(10);
  });
});
