import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { useDeviceStore } from '@/store/device_store';
import { colors } from '@/theme/tokens';

const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockOpenSession = jest.fn();
const mockCloseSession = jest.fn();
const mockReadDataByIdentifier = jest.fn();

// Audit C3: the screen no longer mounts its own stack; it establishes the active session and reads via withTransport.
// Getter: the module `const`s do not exist yet when the hoisted jest.mock factory is evaluated.
const mockFakeSession = (): unknown => ({
  connector: { connect: mockConnect, disconnect: mockDisconnect },
  handler: {
    openSession: mockOpenSession,
    closeSession: mockCloseSession,
    readDataByIdentifier: (did: string) => mockReadDataByIdentifier(did)
  }
});
jest.mock('@/services/connection_session', () => ({
  establishSession: jest.fn(async (address: string) => {
    await mockConnect(address);
    return mockFakeSession();
  })
}));
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

import { DiagnosticProbeScreen } from './DiagnosticProbeScreen';

describe('DiagnosticProbeScreen (SPEC 0024, RF7)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
    mockDisconnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
    mockCloseSession.mockResolvedValue(undefined);
    useDeviceStore.setState({ selectedDevice: null, activeSession: null });
  });

  it('renders without crashing', () => {
    expect(() => render(<DiagnosticProbeScreen />)).not.toThrow();
  });

  it('prefills the address input from the last-selected device in the store', () => {
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 }
    });
    render(<DiagnosticProbeScreen />);
    expect(screen.getByDisplayValue('AA:BB:CC:DD:EE:FF')).toBeTruthy();
  });

  it('without an active session: establishes it (stays as the app session), reads IDE00193 via withTransport and shows bar + hex', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 }
    });

    render(<DiagnosticProbeScreen />);
    fireEvent.press(screen.getByText('Leer IDE00193'));

    await waitFor(() => {
      expect(mockReadDataByIdentifier).toHaveBeenCalledWith('IDE00193');
    });
    expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');

    await waitFor(() => {
      expect(screen.getByTestId('probe-result-value')).toBeTruthy();
    });
    expect(screen.getByTestId('probe-result-value').props.children.join('')).toContain('12');
    expect(screen.getByTestId('probe-result-raw').props.children.join('')).toContain('18');
    expect(useDeviceStore.getState().activeSession).not.toBeNull();
    expect(useDeviceStore.getState().connectionStatus).toBe('connected');
    expect(mockDisconnect).not.toHaveBeenCalled();
  });

  it('with an active session: does not connect again, reuses the session', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 },
      activeSession: mockFakeSession() as never
    });
    render(<DiagnosticProbeScreen />);
    fireEvent.press(screen.getByText('Leer IDE00193'));
    await waitFor(() => expect(screen.getByTestId('probe-result-value')).toBeTruthy());
    expect(mockConnect).not.toHaveBeenCalled();
  });

  it('shows an error when the connection fails', async () => {
    mockConnect.mockRejectedValue(new Error('No se pudo conectar'));
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 }
    });

    render(<DiagnosticProbeScreen />);
    fireEvent.press(screen.getByText('Leer IDE00193'));

    await waitFor(() => {
      expect(screen.getByTestId('probe-error')).toBeTruthy();
    });
    expect(screen.getByTestId('probe-error').props.children).toBe('No se pudo conectar');
    expect(useDeviceStore.getState().activeSession).toBeNull();
  });

  it('does not attempt to connect when the address field is empty', () => {
    render(<DiagnosticProbeScreen />);
    fireEvent.press(screen.getByText('Leer IDE00193'));
    expect(mockConnect).not.toHaveBeenCalled();
  });
});

/**
 * SPEC 0027 (contract §3, §6.3) — Revlink theming (CA3). Old palette forbidden:
 * ['#555','#ccc','#2f6fed','#a9bdea','#fff','#e8f5e9','#2e7d32','#1b5e20','#4c7c50','#c62828'].
 * Reuses this file's module-level vgate_stack mocks.
 */
describe('DiagnosticProbeScreen (SPEC 0027 — Revlink theming, CA3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
    mockDisconnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
    mockCloseSession.mockResolvedValue(undefined);
    useDeviceStore.setState({ selectedDevice: null, activeSession: null });
  });

  it('themes title, label and input (disabled probe button, no selected device)', () => {
    render(<DiagnosticProbeScreen />);

    expect(screen.getByText('Diagnóstico BLE (RF7)')).toHaveStyle({ color: colors.fg });
    expect(screen.getByText('Dirección BLE (MAC)')).toHaveStyle({ color: colors.muted });
    expect(screen.getByPlaceholderText('AA:BB:CC:DD:EE:FF')).toHaveStyle({
      borderColor: colors.borderStrong,
      color: colors.fg
    });
    expect(screen.getByTestId('probe-button')).toHaveStyle({ backgroundColor: colors.surface2 });
    expect(screen.getByText('Leer IDE00193')).toHaveStyle({ color: colors.accent });
  });

  it('themes the enabled probe button and the success result card', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 }
    });

    render(<DiagnosticProbeScreen />);

    expect(screen.getByTestId('probe-button')).toHaveStyle({ backgroundColor: colors.accentDim });

    fireEvent.press(screen.getByText('Leer IDE00193'));

    await waitFor(() => {
      expect(screen.getByTestId('probe-result')).toHaveStyle({ backgroundColor: colors.successDim });
    });
    expect(screen.getByText('Resultado')).toHaveStyle({ color: colors.success });
    expect(screen.getByTestId('probe-result-value')).toHaveStyle({ color: colors.fg });
    expect(screen.getByTestId('probe-result-raw')).toHaveStyle({ color: colors.muted });
  });

  it('themes the error text with colors.danger', async () => {
    mockConnect.mockRejectedValue(new Error('No se pudo conectar'));
    useDeviceStore.setState({
      selectedDevice: { id: 'd1', address: 'AA:BB:CC:DD:EE:FF', name: 'Vgate iCar Pro', rssi: -50 }
    });

    render(<DiagnosticProbeScreen />);
    fireEvent.press(screen.getByText('Leer IDE00193'));

    await waitFor(() => {
      expect(screen.getByTestId('probe-error')).toHaveStyle({ color: colors.danger });
    });
  });
});
