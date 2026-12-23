import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { TripComparison } from '@/lib/trip_compare';

const mockList = jest.fn();
const mockCompare = jest.fn();
jest.mock('@/services/trip_compare_service', () => ({ listComparableTrips: () => mockList(), compareStoredTrips: (...a: unknown[]) => mockCompare(...a) }));
jest.mock('@/lib/logger', () => ({ logError: jest.fn() }));

import { TripCompareScreen, togglePick } from './TripCompareScreen';

const trip = (id: number) => ({ id, startedAt: id * 1000, endedAt: id * 1000 + 60_000, endReason: 'user', bytes: 1, samples: 10 });
const diff = (ref: string, name: string) => ({ ref, name, unit: 'V', decimals: 1, a: 14, b: 13, effect: -2, sharedBins: 2 });
const COMPARISON: TripComparison = { different: [diff('PID:42', 'Tensión')], similar: [diff('PID:0B', 'Presión')], insufficient: [{ ref: 'x', name: 'Aceite' }], problem: null };

beforeEach(() => {
  mockList.mockReset().mockResolvedValue([trip(3), trip(2), trip(1)]);
  mockCompare.mockReset().mockResolvedValue(COMPARISON);
});

describe('TripCompareScreen (SPEC 0087 AC5)', () => {
  it('keeps at most two picks', () => {
    expect(togglePick([1], 1)).toEqual([]);
    expect(togglePick([1, 2], 3)).toEqual([2, 3]);
  });

  it.each([[[], 'No hay viajes registrados'], [[trip(1)], 'Solo hay un viaje registrado']])('explains that two trips are needed', async (list, title) => {
    mockList.mockResolvedValue(list);
    render(<TripCompareScreen />);
    await waitFor(() => expect(screen.getByText(title)).toBeTruthy());
  });

  it('compares the older with the newer and shows the three groups', async () => {
    render(<TripCompareScreen />);
    await waitFor(() => expect(screen.getByTestId('trip-compare-pick-3')).toBeTruthy());
    fireEvent.press(screen.getByTestId('trip-compare-pick-3'));
    fireEvent.press(screen.getByTestId('trip-compare-run'));
    expect(mockCompare).not.toHaveBeenCalled(); // only one picked
    fireEvent.press(screen.getByTestId('trip-compare-pick-1'));
    fireEvent.press(screen.getByTestId('trip-compare-run'));
    await waitFor(() => expect(screen.getByTestId('trip-compare-summary')).toBeTruthy());
    expect(mockCompare).toHaveBeenCalledWith(1, 3);
    expect(screen.getByText('14,0 → 13,0 V (−1,0)')).toBeTruthy();
    fireEvent.press(screen.getByTestId('trip-compare-similar-toggle'));
    fireEvent.press(screen.getByTestId('trip-compare-insufficient-toggle'));
    expect(screen.getByText('Presión')).toBeTruthy();
    expect(screen.getByText('Aceite')).toBeTruthy();
    fireEvent.press(screen.getByTestId('trip-compare-pick-2')); // another choice clears the old answer
    expect(screen.queryByTestId('trip-compare-result')).toBeNull();
  });

  it('says plainly that there is not enough data', async () => {
    mockCompare.mockResolvedValue({ different: [], similar: [], insufficient: [], problem: 'no_shared_bins' });
    render(<TripCompareScreen />);
    await waitFor(() => expect(screen.getByTestId('trip-compare-pick-3')).toBeTruthy());
    fireEvent.press(screen.getByTestId('trip-compare-pick-3'));
    fireEvent.press(screen.getByTestId('trip-compare-pick-2'));
    fireEvent.press(screen.getByTestId('trip-compare-run'));
    await waitFor(() => expect(screen.getByText(/No hay datos suficientes/)).toBeTruthy());
  });

  it('shows errors of the list and of the comparison', async () => {
    mockCompare.mockRejectedValue(new Error('boom'));
    const { unmount } = render(<TripCompareScreen />);
    await waitFor(() => expect(screen.getByTestId('trip-compare-pick-3')).toBeTruthy());
    fireEvent.press(screen.getByTestId('trip-compare-pick-3'));
    fireEvent.press(screen.getByTestId('trip-compare-pick-2'));
    fireEvent.press(screen.getByTestId('trip-compare-run'));
    await waitFor(() => expect(screen.getByText(/Algo ha fallado/)).toBeTruthy());
    unmount();
    mockList.mockRejectedValue(new Error('boom'));
    render(<TripCompareScreen />);
    await waitFor(() => expect(screen.getByText(/Algo ha fallado/)).toBeTruthy());
    await act(async () => undefined);
  });
});
