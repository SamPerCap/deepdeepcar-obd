/** SPEC 0075 RF4 — discovery card moved from Ajustes (ports SPEC 0028 CA3/CA4 and the driving tests). */
const mockRunDiscovery = jest.fn();
jest.mock('@/services/discovery_runner', () => ({ runDiscovery: (...a: unknown[]) => mockRunDiscovery(...a) }));

const mockLoadDiscoveryReport = jest.fn();
const mockLoadDiscoveryReports = jest.fn();
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: (...a: unknown[]) => mockLoadDiscoveryReport(...a),
  loadDiscoveryReports: (...a: unknown[]) => mockLoadDiscoveryReports(...a)
}));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { DiscoveryCard } from './DiscoveryCard';
import { useDeviceStore } from '@/store/device_store';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';
import { resetDiscoveryStoreForTests, useDiscoveryStore } from '@/store/discovery_store';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { humanizeError } from '@/lib/humanize_error';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

const session = { connector: {}, handler: {} } as unknown as VgateStack;
const supported = (id: string): DiscoveredCode =>
  DiscoveredCode.create({ kind: 'DID', id, ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] });

describe('DiscoveryCard (SPEC 0075)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDiscoveryStoreForTests();
    mockLoadDiscoveryReport.mockResolvedValue(null);
    mockLoadDiscoveryReports.mockResolvedValue([]);
    useDeviceStore.setState({ connectionStatus: 'disconnected', activeSession: null });
    useDrivingStore.getState().reset();
    useCopilotStore.setState({ enabled: false });
  });

  it('without a session the button is disabled with a note', () => {
    render(<DiscoveryCard />);
    expect(screen.getByTestId('discovery-button').props.accessibilityState?.disabled).toBe(true);
    expect(screen.getByTestId('discovery-no-connection-note')).toBeTruthy();
    fireEvent.press(screen.getByTestId('discovery-button'));
    expect(mockRunDiscovery).not.toHaveBeenCalled();
  });

  it('runs discovery, shows progress, then reloads the count', async () => {
    useDeviceStore.setState({ activeSession: session, connectionStatus: 'connected' });
    let finish: () => void = () => {};
    mockRunDiscovery.mockImplementation((_s: VgateStack, onProgress: (p: unknown) => void) => {
      onProgress({ scanned: 5, total: 10, found: 2, ecuAddress: '714' });
      return new Promise<void>((r) => (finish = r));
    });
    render(<DiscoveryCard />);
    fireEvent.press(screen.getByTestId('discovery-button'));
    await waitFor(() => expect(screen.getByTestId('discovery-progress-label').props.children).toBe('Cuadro de instrumentos: Revisados 5 de 10 · 2 encontrados'));
    expect(screen.getByTestId('discovery-button').props.accessibilityState?.disabled).toBe(true);
    mockLoadDiscoveryReport.mockResolvedValue(DiscoveryReport.create('seat-ibiza-6f', '7E0', [supported('0193'), supported('0194')]));
    await act(async () => finish());
    await waitFor(() => expect(screen.getByTestId('discovery-count').props.children).toBe(2));
    expect(screen.getByTestId('discovery-summary').props.children).toBe('sensores encontrados');
    expect(screen.getByTestId('discovery-button').props.accessibilityState?.disabled).toBe(false);
  });

  it('keeps showing a run started before it mounted (segment switch)', () => {
    useDiscoveryStore.setState({ running: true, progress: { scanned: 1, total: 4, found: 0 } });
    useDeviceStore.setState({ activeSession: session, connectionStatus: 'connected' });
    render(<DiscoveryCard />);
    expect(screen.getByTestId('discovery-progress-label').props.children).toBe('Revisados 1 de 4 · 0 encontrados');
  });

  it('shows the humanized error', async () => {
    useDeviceStore.setState({ activeSession: session, connectionStatus: 'connected' });
    mockRunDiscovery.mockRejectedValue(new Error('BLE desconectado'));
    render(<DiscoveryCard />);
    fireEvent.press(screen.getByTestId('discovery-button'));
    await waitFor(() => expect(screen.getByTestId('discovery-error').props.children).toBe(humanizeError(new Error('BLE desconectado'))));
  });

  it('blocked while driving; co-pilot lifts it', () => {
    useDeviceStore.setState({ activeSession: session, connectionStatus: 'connected' });
    render(<DiscoveryCard />);
    act(() => useDrivingStore.getState().updateSpeed(50));
    expect(screen.getByTestId('discovery-driving-note')).toBeTruthy();
    fireEvent.press(screen.getByTestId('discovery-button'));
    expect(mockRunDiscovery).not.toHaveBeenCalled();
    act(() => useCopilotStore.setState({ enabled: true }));
    expect(screen.queryByTestId('discovery-driving-note')).toBeNull();
    expect(screen.getByTestId('discovery-button').props.accessibilityState).toMatchObject({ disabled: false });
  });
});
