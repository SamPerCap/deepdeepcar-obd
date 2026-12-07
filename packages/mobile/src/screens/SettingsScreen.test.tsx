/**
 * SPEC 0028 (contract §9.1) — SettingsScreen.tsx: RF3-RF7, CA3/CA4/CA5/CA6 +
 * RF6 hydration. `@/services/discovery_runner` and
 * `@/services/discovery_repository` and `@/services/clipboard` are mocked so
 * this is a pure UI-wiring test — CodeDiscoveryService/scanners/SQLite are
 * covered by their own test files
 * (code_discovery_service.test.ts/discovery_repository.test.ts/
 * discovery_runner.test.ts). `device_store` (`activeSession`/
 * `connectionStatus`) is reset in beforeEach, same pattern as
 * DiagnosticProbeScreen.test.tsx/HomeScreen.test.tsx.
 */
const mockRunDiscovery = jest.fn();
// SPEC 0044: recording section (SQLite + expo-sharing) is out of scope for these tests.
jest.mock('@/components/RecordingSettingsSection', () => ({ RecordingSettingsSection: () => null }));

jest.mock('@/services/discovery_runner', () => ({
  runDiscovery: (...args: unknown[]) => mockRunDiscovery(...args),
  LOCAL_VEHICLE_ID: 'seat-ibiza-6f'
}));

const mockLoadDiscoveryReport = jest.fn();
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: (...args: unknown[]) => mockLoadDiscoveryReport(...args),
  loadDiscoveryReports: async () => []
}));

const mockCopyToClipboard = jest.fn();
jest.mock('@/services/clipboard', () => ({
  copyToClipboard: (...args: unknown[]) => mockCopyToClipboard(...args)
}));

import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { SettingsScreen } from './SettingsScreen';
import { useDeviceStore } from '@/store/device_store';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { useDiscoveryStore } from '@/store/discovery_store';

/** U7: the technical list lives in Opciones avanzadas; waits for the summary and opens it. */
async function openAdvanced(): Promise<void> {
  fireEvent.press(screen.getByTestId('settings-advanced-toggle'));
  await waitFor(() => expect(screen.getByTestId('settings-results-list')).toBeTruthy());
}


function makeSupportedDid193(): DiscoveredCode {
  // 4-hex '0193' matches SENSOR_CATALOG's 'IDE00193' (Presión Refrigerante HVAC) via endsWith.
  return DiscoveredCode.create({
    kind: 'DID',
    id: '0193',
    ecuAddress: '7E0',
    status: 'SUPPORTED',
    payloadLength: 1,
    sampleBytes: [0x18]
  });
}

function makeLockedUnmatched(): DiscoveredCode {
  return DiscoveredCode.create({ kind: 'DID', id: 'FFFF', ecuAddress: '7E0', status: 'LOCKED', nrc: 51 });
}

describe('SettingsScreen (SPEC 0028)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoadDiscoveryReport.mockResolvedValue(null);
    useDeviceStore.setState({ connectionStatus: 'disconnected', activeSession: null });
  });

  it('renders without crashing and with no results list before any report exists', async () => {
    render(<SettingsScreen />);

    expect(screen.getByTestId('settings-screen')).toBeTruthy();
    await waitFor(() => expect(mockLoadDiscoveryReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0'));
    expect(screen.queryByTestId('settings-results-list')).toBeNull();
  });

  describe('CA5: results list — status chip + sensor name cross-match', () => {
    it('shows the code label, the sensor name when the DID matches SENSOR_CATALOG, and the correct status chip for each code', async () => {
      const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [makeSupportedDid193(), makeLockedUnmatched()]);
      mockLoadDiscoveryReport.mockResolvedValue(report);

      render(<SettingsScreen />);

      await openAdvanced();

      expect(screen.getByTestId('settings-result-DID-0193-label').props.children).toBe('IDE0193');
      expect(screen.getByTestId('settings-result-DID-0193-name').props.children).toBe('Presión del refrigerante del aire acondicionado');
      expect(screen.getByTestId('settings-result-DID-0193-status').props.children).toBe('Disponible');

      expect(screen.getByTestId('settings-result-DID-FFFF-label').props.children).toBe('IDE FFFF'.replace(' ', ''));
      expect(screen.queryByTestId('settings-result-DID-FFFF-name')).toBeNull();
      expect(screen.getByTestId('settings-result-DID-FFFF-status').props.children).toBe('Protegido');
    });
  });

  describe('CA6: copy report as JSON', () => {
    it('copies JSON.stringify(report.toJSON()) to the clipboard when "Copiar lista (JSON)" is pressed', async () => {
      const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [makeSupportedDid193()]);
      mockLoadDiscoveryReport.mockResolvedValue(report);

      render(<SettingsScreen />);
      await openAdvanced();

      fireEvent.press(screen.getByTestId('settings-copy-button'));

      expect(mockCopyToClipboard).toHaveBeenCalledWith(JSON.stringify(report.toJSON()));
    });

    it('does not show the copy button before any report exists', () => {
      render(<SettingsScreen />);

      expect(screen.queryByTestId('settings-copy-button')).toBeNull();
    });
  });

  describe('RF6: hydration of a previously persisted catalog', () => {
    it('loads and shows the persisted catalog on mount, without the user pressing the discover button', async () => {
      const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [makeSupportedDid193()]);
      mockLoadDiscoveryReport.mockResolvedValue(report);

      render(<SettingsScreen />);

      await openAdvanced();
      expect(mockLoadDiscoveryReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0');
      expect(mockRunDiscovery).not.toHaveBeenCalled();
    });
  });

  describe('Audit U7/P1-17: no jargon and blocked while driving', () => {
    it('technical content is hidden until Opciones avanzadas is opened', () => {
      render(<SettingsScreen />);
      expect(screen.queryByTestId('settings-advanced')).toBeNull();
      fireEvent.press(screen.getByTestId('settings-advanced-toggle'));
      expect(screen.getByTestId('settings-advanced')).toBeTruthy();
    });

    it('step 2: Dispositivos on top and Registros/Diagnóstico BLE under «Desarrollador»', () => {
      const navigation = { navigate: jest.fn() } as unknown as NonNullable<React.ComponentProps<typeof SettingsScreen>>['navigation'];
      render(<SettingsScreen navigation={navigation} />);
      fireEvent.press(screen.getByTestId('settings-open-devices'));
      expect(screen.queryByTestId('settings-open-logs')).toBeNull(); // paso 7: Desarrollador plegado
      fireEvent.press(screen.getByTestId('settings-developer'));
      fireEvent.press(screen.getByTestId('settings-open-logs'));
      fireEvent.press(screen.getByTestId('settings-open-diagnostic'));
      expect((navigation as unknown as { navigate: jest.Mock }).navigate.mock.calls).toEqual([['Devices'], ['Logs'], ['Diagnostic']]);
    });

    it('SPEC 0075: discovery moved to Coche; the co-pilot toggle stays; the report reloads after a run', async () => {
      render(<SettingsScreen />);
      expect(screen.queryByText('Detectar sensores de mi coche')).toBeNull();
      expect(screen.getByTestId('settings-copilot')).toBeTruthy();
      await waitFor(() => expect(mockLoadDiscoveryReport).toHaveBeenCalledTimes(1));
      act(() => useDiscoveryStore.setState((st) => ({ revision: st.revision + 1 })));
      await waitFor(() => expect(mockLoadDiscoveryReport).toHaveBeenCalledTimes(2));
    });
  });
});
