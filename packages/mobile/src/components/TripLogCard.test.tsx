jest.mock('@/services/trip_service', () => ({
  IDLE_STOP_OPTIONS_MIN: [2, 5, 10],
  TripStartError: class TripStartError extends Error {},
  hydrateTripStore: jest.fn(async () => undefined),
  setTripIdleStopMin: jest.fn(async (min: number) => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('@/store/trip_store').useTripStore.getState().setIdleStopMin(min);
  }),
  countStudyCandidates: jest.fn(async () => 0),
  startTrip: jest.fn(async () => 1),
  stopTrip: jest.fn(async () => undefined)
}));
jest.mock('@/services/trip_export', () => ({ exportTrip: jest.fn(async () => undefined) }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { TripLogCard, studyText, tripStatusText } from './TripLogCard';
import { useDeviceStore } from '@/store/device_store';
import { useTripStore } from '@/store/trip_store';
import type { TripStatus } from '@/services/trip_logger';
import { TripStartError, countStudyCandidates } from '@/services/trip_service';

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

describe('TripLogCard compact (SPEC 0088, driving lock)', () => {
  it('keeps start/stop and the status; no help, modes, idle options or export', async () => {
    (countStudyCandidates as jest.Mock).mockClear();
    useDeviceStore.setState({ connectionStatus: 'connected' });
    useTripStore.setState({ status: { ...STATUS, active: false, endReason: 'user' }, lastTripId: 3 });
    const onStart = jest.fn(async () => 1);
    render(<TripLogCard compact onStart={onStart} />);
    expect(screen.getByTestId('trip-log-status')).toBeTruthy();
    for (const id of ['trip-log-help', 'trip-log-mode-study', 'trip-log-idle-5', 'trip-log-export']) expect(screen.queryByTestId(id)).toBeNull();
    expect(countStudyCandidates).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.press(screen.getByTestId('trip-log-toggle'));
    });
    expect(onStart).toHaveBeenCalledWith('normal');
  });
});

describe('TripLogCard consumption (SPEC 0081)', () => {
  it('shows km, litres and L/100 km under the status', () => {
    useTripStore.setState({ status: { ...STATUS, distanceKm: 45.51, fuelLitres: 2.32 }, lastTripId: 3 });
    render(<TripLogCard />);
    expect(screen.getByTestId('trip-log-consumption').props.children).toBe(
      `45,5 km · 2,32 L · ${((2.32 / 45.51) * 100).toFixed(1).replace('.', ',')} L/100 km`
    );
  });

  it('distance only without a fuel-rate signal; nothing before the first sample of a status', () => {
    useTripStore.setState({ status: { ...STATUS, distanceKm: 3.2, fuelLitres: null }, lastTripId: 3 });
    const { unmount } = render(<TripLogCard />);
    expect(screen.getByTestId('trip-log-consumption').props.children).toBe('3,2 km');
    unmount();
    useTripStore.setState({ status: STATUS, lastTripId: 3 });
    render(<TripLogCard />);
    expect(screen.queryByTestId('trip-log-consumption')).toBeNull();
  });

  it('SPEC 0082: says how much of the trip was integrated when it is under 90 %', () => {
    useTripStore.setState({ status: { ...STATUS, distanceKm: 19.9, fuelLitres: null, coverage: 0.52 }, lastTripId: 3 });
    render(<TripLogCard />);
    expect(screen.getByTestId('trip-log-consumption').props.children).toBe('19,9 km · 52 % del viaje');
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

describe('TripLogCard study mode (SPEC 0083 AC8)', () => {
  const candidates = countStudyCandidates as jest.Mock;
  afterEach(() => candidates.mockImplementation(async () => 0));

  it('offers the choice, explains it, starts in that mode and goes back to Normal', async () => {
    candidates.mockImplementation(async () => 165);
    useDeviceStore.setState({ connectionStatus: 'connected' });
    const onStart = jest.fn(async () => 1);
    render(<TripLogCard onStart={onStart} />);
    fireEvent.press(await screen.findByTestId('trip-log-mode-study'));
    expect(screen.getByTestId('trip-log-help').props.children).toMatch(/^Lee pocos códigos desconocidos muchas veces/);
    await act(async () => {
      fireEvent.press(screen.getByTestId('trip-log-toggle'));
    });
    expect(onStart).toHaveBeenLastCalledWith('study');
    act(() => useTripStore.setState({ status: { ...STATUS, study: { group: 1, studied: 0, remaining: 165 } } }));
    expect(screen.queryByTestId('trip-log-mode-study')).toBeNull();
    expect(screen.getByTestId('trip-log-help').props.children).toMatch(/^Lee pocos/);
    act(() => useTripStore.setState({ status: { ...STATUS, active: false } }));
    await screen.findByTestId('trip-log-mode-study');
    await act(async () => {
      fireEvent.press(screen.getByTestId('trip-log-toggle'));
    });
    expect(onStart).toHaveBeenLastCalledWith('normal');
  });

  it('hides the choice without candidates or without a connection', async () => {
    useDeviceStore.setState({ connectionStatus: 'connected' });
    const { unmount } = render(<TripLogCard />);
    await act(async () => undefined);
    expect(screen.queryByTestId('trip-log-mode-study')).toBeNull();
    unmount();
    candidates.mockImplementation(async () => 5);
    useDeviceStore.setState({ connectionStatus: 'disconnected' });
    render(<TripLogCard />);
    await act(async () => undefined);
    expect(screen.queryByTestId('trip-log-mode-study')).toBeNull();
  });

  it('shows the progress of a study trip only', () => {
    expect(studyText({ ...STATUS, study: { group: 2, studied: 24, remaining: 141 } })).toBe('Grupo 2 · 24 códigos estudiados · quedan 141');
    expect(studyText({ ...STATUS, study: { group: 1, studied: 1, remaining: 1 } })).toBe('Grupo 1 · 1 código estudiado · queda 1');
    expect(studyText(STATUS)).toBeNull();
    useTripStore.setState({ status: { ...STATUS, study: { group: 2, studied: 24, remaining: 141 } }, lastTripId: 3 });
    render(<TripLogCard />);
    expect(screen.getByTestId('trip-log-study')).toBeTruthy();
  });
});
