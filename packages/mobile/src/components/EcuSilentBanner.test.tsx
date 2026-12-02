import React from 'react';
import { render, act } from '@testing-library/react-native';
import { EcuSilentBanner } from './EcuSilentBanner';
import { useDeviceStore } from '@/store/device_store';

beforeEach(() => {
  act(() => {
    useDeviceStore.setState({ connectionStatus: 'connected', ecuSilent: false });
  });
});

describe('EcuSilentBanner', () => {
  it('hidden while the ECU answers', () => {
    const screen = render(<EcuSilentBanner />);
    expect(screen.queryByTestId('ecu-silent-banner')).toBeNull();
  });

  it('shown when the ECU goes silent and hidden again when it answers', () => {
    const screen = render(<EcuSilentBanner />);
    act(() => useDeviceStore.getState().setEcuSilent(true));
    expect(screen.getByText('Contacto quitado')).toBeTruthy();
    act(() => useDeviceStore.getState().setEcuSilent(false));
    expect(screen.queryByTestId('ecu-silent-banner')).toBeNull();
  });

  it('hidden when disconnected (the connection card already says so)', () => {
    act(() => useDeviceStore.setState({ connectionStatus: 'disconnected', ecuSilent: true }));
    const screen = render(<EcuSilentBanner />);
    expect(screen.queryByTestId('ecu-silent-banner')).toBeNull();
  });

  it('a new session clears the flag', () => {
    act(() => useDeviceStore.getState().setEcuSilent(true));
    act(() => useDeviceStore.getState().setActiveSession(null));
    expect(useDeviceStore.getState().ecuSilent).toBe(false);
  });
});
