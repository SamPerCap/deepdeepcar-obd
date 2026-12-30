import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockSave = jest.fn();
jest.mock('@/services/own_vehicle_repository', () => ({ loadOwnVehicleHash: jest.fn(), saveOwnVehicleHash: (h: string) => mockSave(h) }));
import { OtherCarBanner } from './OtherCarBanner';
import { useDeviceStore } from '@/store/device_store';

it('shows only with another car connected, and «Es mi coche» adopts it', async () => {
  useDeviceStore.setState({ connectionStatus: 'connected', otherCarHash: null });
  const screen = render(<OtherCarBanner />);
  expect(screen.queryByTestId('other-car-banner')).toBeNull();
  act(() => useDeviceStore.getState().setOtherCarHash('abc'));

  mockSave.mockRejectedValueOnce(new Error('disk full'));
  fireEvent.press(screen.getByTestId('other-car-adopt'));
  await waitFor(() => expect(screen.getByText(/No se pudo guardar/)).toBeTruthy());

  mockSave.mockResolvedValueOnce(undefined);
  fireEvent.press(screen.getByTestId('other-car-adopt'));
  await waitFor(() => expect(screen.queryByTestId('other-car-banner')).toBeNull());
  expect(mockSave).toHaveBeenLastCalledWith('abc');
});
