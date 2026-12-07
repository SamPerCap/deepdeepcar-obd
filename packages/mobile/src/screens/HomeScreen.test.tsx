/**
 * SPEC 0025 — HomeScreen rewrite (REWRITES the SPEC 0008 scaffold suite per
 * contract §0.1/§5/§7): composes AppHeader + hero + 2 HealthCards + 3 quick
 * actions + alerts panel, while preserving SensorMenu (SPEC 0008) and the BLE
 * diagnostic-probe link (SPEC 0024, RF7).
 *
 * `@/hooks/useConnection` is mocked so CA6 can assert the exact real
 * function is invoked (no `setTimeout` simulation) without exercising the
 * real BLE/device-api path — that path is covered separately and in full by
 * `useConnection.test.ts`, which this SPEC does not touch.
 *
 * SPEC 0026 (§11.4) — REWRITE: Home now mounts TelemetryWidgetGrid, backed by
 * usePinnedWidgets/useLiveReadings. Both hooks are mocked here (they touch
 * SQLite/timers, which HomeScreen.test must not exercise per contract's own
 * risk note §14.3) — their own behaviour is covered by
 * usePinnedWidgets.test.tsx/useLiveReadings.test.ts. ALL SPEC 0025 assertions
 * below are preserved unchanged.
 *
 * SPEC 0028 (contract §10.5) — adds one case: the header menu's "Ajustes"
 * link (no longer a placeholder, RF3) navigates to 'Settings'. All previous
 * assertions preserved unchanged.
 * SPEC 0029 (contract §7.4/§35) — adds one case: the header menu's
 * "Registros" link navigates to 'Logs'. All previous assertions preserved
 * unchanged.
 *
 * SPEC 0034 (contract §8.5) — the `SensorMenu` block is replaced by the
 * "Sensores del vehículo" panel backed by `useIdentifiedCatalog`
 * (mocked, same pattern as usePinnedWidgets/useLiveReadings). Grid pins and
 * testIDs move to canonical refs ('DID:0093'...). The diagnostic
 * button changes text (RF6, same testID/navigation). The 2 SensorMenu cases
 * are removed (component deleted, per-sensor navigation deferred to
 * SPEC 0035); the rest of SPEC 0025/0026/0028/0029 is kept.
 */
const mockReconnect = jest.fn();
jest.mock('@/hooks/useConnection', () => ({
  useConnection: () => ({ error: null, reconnect: mockReconnect })
}));

const mockQuickRead = jest.fn();
jest.mock('@/services/home_quick_read', () => ({ quickRead: () => mockQuickRead() }));
const mockConnectOffline = jest.fn();
jest.mock('@/services/offline_connect', () => ({ connectOffline: (a: string, n: string) => mockConnectOffline(a, n) }));

const mockToggle = jest.fn();
let mockPinned: string[] = ['DID:0093', 'DID:0001', 'DID:0002'];
jest.mock('@/hooks/usePinnedWidgets', () => ({
  usePinnedWidgets: () => ({ pinned: mockPinned, toggle: mockToggle, ready: true })
}));

let mockReadings: Record<string, SensorReadingResponseDTO | null> = {};
const mockLiveArgs: unknown[][] = [];
jest.mock('@/hooks/useLiveReadings', () => ({
  useLiveReadings: (...a: unknown[]) => {
    mockLiveArgs.push(a);
    return mockReadings;
  }
}));

// SPEC 0058: Sensores card and favourites (no SQLite in this suite).
let mockExplorerItems: unknown[] = [];
jest.mock('@/services/explorer_catalog', () => ({ loadExplorerItems: jest.fn(async () => mockExplorerItems) }));
jest.mock('@/services/explorer_favorites_repository', () => ({
  loadExplorerFavorites: jest.fn(async () => []),
  saveExplorerFavorites: jest.fn(async () => undefined)
}));

let mockCatalog: { sensors: readonly IdentifiedSensor[]; source: 'discovery' | 'fallback'; ready: boolean };
jest.mock('@/hooks/useIdentifiedCatalog', () => ({
  useIdentifiedCatalog: () => mockCatalog
}));

import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react-native';
import { HomeScreen } from './HomeScreen';
import { useDeviceStore } from '@/store/device_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { fallbackVagSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor } from '@/lib/identify_codes';
import type { ConnectionStatus } from '@/store/device_store';
import type { HomeScreenProps } from '@/navigation/types';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { IdentifiedKnownSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { buildExplorerItems } from '@/lib/explorer_view';
import { useExplorerFavorites } from '@/store/explorer_favorites_store';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} is not in catalog 0032`);
  return {
    kind,
    code,
    ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: 0,
    sampleBytes: [],
    identified: true,
    definition
  };
}

/**
 * Hex color owned by the pre-0025 scaffold HomeScreen ('#2f6fed' secondary
 * button border/text) plus the pre-0025 VehicleInfoCard colors that would
 * still show up here via composition ('#1a1a1a', '#e0e4ea').
 */
const OLD_SCAFFOLD_COLORS = ['#2f6fed', '#1a1a1a', '#e0e4ea'];

const STATUSES: ConnectionStatus[] = ['connected', 'connecting', 'disconnected'];
const CONN_PILL_LABEL_BY_STATUS: Record<ConnectionStatus, string> = {
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace'
};

function makeNavigation(): HomeScreenProps['navigation'] {
  return { navigate: jest.fn() } as unknown as HomeScreenProps['navigation'];
}

describe('HomeScreen (SPEC 0025)', () => {
  beforeEach(() => {
    mockPinned = ['DID:0093', 'DID:0001', 'DID:0002'];
    mockReadings = {};
    mockCatalog = { sensors: fallbackVagSensors(), source: 'fallback', ready: true };
  });

  afterEach(() => {
    useDeviceStore.setState({
      connectionStatus: 'disconnected',
      connectedDeviceName: null,
      devices: [],
      selectedDevice: null,
      isConnecting: false,
      activeSession: null,
      offlineDemo: false,
      connectionProgress: null
    });
    useHealthReportStore.getState().reset();
    jest.clearAllMocks();
  });

  it('renders without crashing', () => {
    expect(() => render(<HomeScreen />)).not.toThrow();
    expect(screen.getByTestId('home-screen')).toBeTruthy();
  });

  it('shows the AppHeader brand instead of the old welcome text (CA1)', () => {
    render(<HomeScreen />);

    expect(screen.getByText('DeepDeepCar')).toBeTruthy();
    expect(screen.queryByTestId('home-welcome')).toBeNull();
    expect(screen.queryByText('Bienvenido a Coche')).toBeNull();
  });

  it('does not render any hardcoded color from the old scaffold palette (CA1)', () => {
    const { toJSON } = render(<HomeScreen />);
    const rendered = JSON.stringify(toJSON());

    for (const oldColor of OLD_SCAFFOLD_COLORS) {
      expect(rendered).not.toContain(oldColor);
    }
  });

  it.each(STATUSES)('reflects connectionStatus="%s" in the header pill (CA2, via composition)', (status) => {
    useDeviceStore.setState({ connectionStatus: status });
    render(<HomeScreen />);

    expect(screen.getByTestId('conn-pill-label').props.children).toBe(CONN_PILL_LABEL_BY_STATUS[status]);
  });

  it('shows both health cards as nodata when there is no reading', () => {
    render(<HomeScreen />);

    expect(screen.getByTestId('health-card-battery-value').props.children).toBe('—');
    expect(screen.getByTestId('health-card-battery-status').props.children).toBe('? No disponible');
    expect(screen.getByTestId('health-card-coolant-value').props.children).toBe('—');
    expect(screen.getByTestId('health-card-coolant-status').props.children).toBe('? No disponible');
  });

  it('invokes the real useConnection().reconnect when "Conectar/Reconectar" is pressed, with no setTimeout involved (CA6)', () => {
    render(<HomeScreen />);
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');

    fireEvent.press(screen.getByTestId('home-action-connect'));

    expect(mockReconnect).toHaveBeenCalledTimes(1);
    expect(setTimeoutSpy).not.toHaveBeenCalled();

    setTimeoutSpy.mockRestore();
  });

  it('navigates to Devices when "Emparejar un adaptador" is pressed', () => {
    const navigation = makeNavigation();
    render(<HomeScreen navigation={navigation} />);

    fireEvent.press(screen.getByTestId('home-action-pair'));

    expect(navigation.navigate).toHaveBeenCalledWith('Devices');
  });

  describe('block C (audit 2026-11-29)', () => {
    it('U1: does not show a fixed car nor «Todo en rango» without having read', () => {
      render(<HomeScreen />);
      expect(screen.queryByText('Seat Ibiza 6F')).toBeNull();
      expect(screen.queryByText(/Todo en rango/)).toBeNull();
      expect(screen.getByTestId('vehicle-name').props.children).toBe('Vehículo sin identificar');
      expect(screen.getByTestId('home-faults-title').props.children).toBe('Aún no has leído el coche');
      expect(screen.getByTestId('home-faults-state').props.children).toBe('? No disponible');
      expect(screen.queryByTestId('vehicle-wireframe-image')).toBeNull();
    });

    it('U1: reflects the VIN, the warning light and the faults read', () => {
      useHealthReportStore.getState().setQuickRead({ milOn: true, vin: 'VSSZZZ6JZHR000001' });
      useHealthReportStore.getState().set('dtc', {
        dtcs: [{ code: 'P0301', system: 'P', generic: true, status: 'stored', description: 'Fallo de encendido cilindro 1', severity: 'high', known: true }],
        freezeFrame: null,
        errors: []
      });
      render(<HomeScreen />);
      expect(screen.getByTestId('vehicle-name').props.children).toBe('SEAT');
      expect(screen.getByTestId('vehicle-platform').props.children).toContain('2017');
      expect(screen.getByTestId('home-faults-state').props.children).toBe('✕ Problema');
      expect(screen.getByTestId('home-faults-title').props.children).toBe('1 avería confirmada');
    });

    it('U1: health cards with real reading (PID 42 / PID 05)', () => {
      mockReadings = {
        'PID:42': { did: 'PID:42', value: 14.2, unit: 'V', withinRange: true, range: [0, 65.535] },
        'PID:05': { did: 'PID:05', value: 121, unit: '°C', withinRange: true, range: [-40, 215] }
      };
      render(<HomeScreen />);
      expect(screen.getByTestId('health-card-battery-value').props.children).toBe('14.2');
      expect(screen.getByTestId('health-card-coolant-status').props.children).toBe('✕ Problema');
    });

    it('P1-12: no «Probar conexión» nor «Borrar códigos DTC» on Home', () => {
      render(<HomeScreen />);
      expect(screen.queryByTestId('home-diagnostic-button')).toBeNull();
      expect(screen.queryByTestId('home-action-clear-dtc')).toBeNull();
      expect(screen.queryByText(/Borrar códigos/)).toBeNull();
    });

    it('U2: when connected, «Leer averías» launches the quick read in one tap', async () => {
      mockQuickRead.mockResolvedValue(undefined);
      useDeviceStore.setState({ connectionStatus: 'connected' });
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-read-faults'));
      });
      expect(mockQuickRead).toHaveBeenCalledTimes(1);
    });

    it('U2/U4: a read failure is shown humanized, not raw', async () => {
      mockQuickRead.mockRejectedValue(new Error('ELM327: NO DATA'));
      useDeviceStore.setState({ connectionStatus: 'connected' });
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-read-faults'));
      });
      expect(screen.getByTestId('home-error').props.children).toMatch(/no devolvió datos/);
    });

    it('U2 + SPEC 0072 AC6: check and used-car deep-link to Coche → Salud', () => {
      useDeviceStore.setState({ connectionStatus: 'connected' });
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);
      fireEvent.press(screen.getByTestId('home-action-health-check'));
      fireEvent.press(screen.getByTestId('home-action-used-car'));
      expect(navigation.navigate).toHaveBeenNthCalledWith(1, 'Health', { segment: 'health' });
      expect(navigation.navigate).toHaveBeenNthCalledWith(2, 'Health', { segment: 'health' });
    });

    it('step 2: the bottom bar is provided by the navigator, not Home', () => {
      render(<HomeScreen navigation={makeNavigation()} />);
      expect(screen.queryByTestId('main-nav')).toBeNull();
    });

    it('U3: without an adapter, «Probar sin adaptador» connects the demo', async () => {
      mockConnectOffline.mockResolvedValue(undefined);
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-try-demo'));
      });
      expect(mockConnectOffline).toHaveBeenCalledWith('DEMO', 'Demo (replay)');
    });

    it('U3: simulator scenarios are one tap away from Home', async () => {
      mockConnectOffline.mockResolvedValue(undefined);
      render(<HomeScreen />);
      fireEvent.press(screen.getByTestId('home-toggle-sim'));
      const sims = screen.getAllByTestId(/^home-sim-/);
      expect(sims.length).toBeGreaterThan(0);
      await act(async () => {
        fireEvent.press(sims[0]);
      });
      expect(mockConnectOffline.mock.calls[0][0]).toMatch(/^SIM:/);
    });

    it('U3: DEMO badge in the header during an offline session', () => {
      useDeviceStore.setState({ connectionStatus: 'connected', offlineDemo: true });
      render(<HomeScreen />);
      expect(screen.getByTestId('demo-badge')).toBeTruthy();
      expect(screen.queryByTestId('home-action-try-demo')).toBeNull();
    });
  });

  describe('telemetry widget grid (SPEC 0026 RF5)', () => {
    it('mounts the grid with the 3 pinned sensors (canonical refs, SPEC 0034)', () => {
      render(<HomeScreen />);

      expect(screen.getByTestId('telemetry-widget-grid')).toBeTruthy();
      expect(screen.getByTestId('telemetry-widget-DID:0093')).toBeTruthy();
      expect(screen.getByTestId('telemetry-widget-DID:0001')).toBeTruthy();
      expect(screen.getByTestId('telemetry-widget-DID:0002')).toBeTruthy();
    });

    it('opening a pinned widget card navigates to Dashboard with its ref (SPEC 0035 RF4)', () => {
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);

      fireEvent.press(screen.getByTestId('telemetry-widget-DID:0093-open'));

      expect(navigation.navigate).toHaveBeenCalledWith('Dashboard', { ref: 'DID:0093' });
    });
  });

  describe('sensor catalog on Home (SPEC 0034 RF3)', () => {
    it('shows the identified sensors counter and the discovery notice in fallback (CA2)', () => {
      render(<HomeScreen />);

      expect(screen.getByTestId('home-sensor-catalog')).toBeTruthy();
      expect(screen.getByTestId('home-sensor-catalog-count').props.children).toBe(3);
      expect(screen.getByTestId('home-discovery-notice')).toBeTruthy();
    });

    it('hides the notice when the catalog comes from a real discovery', () => {
      mockCatalog = { sensors: [identifiedFixture('PID', '0C')], source: 'discovery', ready: true };
      render(<HomeScreen />);

      expect(screen.queryByTestId('home-discovery-notice')).toBeNull();
      expect(screen.getByTestId('home-sensor-catalog-count').props.children).toBe(1);
    });

    it('SPEC 0073: the featured button opens Datos → Sensores (one sensor list)', () => {
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);

      fireEvent.press(screen.getByTestId('home-open-telemetry'));

      expect(navigation.navigate).toHaveBeenCalledWith('Explorer', { segment: 'sensors' });
    });

    it('CA3: a pinned standard PID renders its widget with a live (mocked) reading', () => {
      mockPinned = ['PID:0C'];
      mockReadings = { 'PID:0C': { did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };
      render(<HomeScreen />);

      const card = screen.getByTestId('telemetry-widget-PID:0C');
      expect(within(card).getByTestId('gauge')).toBeTruthy();
    });
  });

  describe('connection stages (UI step 5a)', () => {
    it('while connecting shows the sequence with the stage in progress', () => {
      useDeviceStore.setState({ connectionStatus: 'connecting', connectionProgress: { stage: 'protocol', failure: null } });
      render(<HomeScreen />);
      expect(screen.getByTestId('connection-stages')).toBeTruthy();
      expect(screen.getByLabelText('Adaptador conectado: hecho')).toBeTruthy();
      expect(screen.getByLabelText('Identificando protocolo: en curso')).toBeTruthy();
      expect(screen.queryByTestId('connection-retry')).toBeNull();
    });

    it('on failure: last correct step, clear cause and Reintentar repeats the last attempt', () => {
      render(<HomeScreen />);
      fireEvent.press(screen.getByTestId('home-action-try-demo'));
      expect(mockConnectOffline).toHaveBeenCalledTimes(1);
      act(() => {
        useDeviceStore.setState({ connectionStatus: 'disconnected', connectionProgress: { stage: 'ecu_detected', failure: new Error('NO DATA') } });
      });
      expect(screen.getByText(/Último paso correcto: Adaptador conectado/)).toBeTruthy();
      expect(screen.getByTestId('connection-failure-cause').props.children).toMatch(/La centralita no devolvió datos/);
      fireEvent.press(screen.getByTestId('connection-retry'));
      expect(mockConnectOffline).toHaveBeenCalledTimes(2);
    });

    it('connected without failure: the card disappears', () => {
      useDeviceStore.setState({ connectionStatus: 'connected', connectionProgress: { stage: 'ready', failure: null } });
      render(<HomeScreen />);
      expect(screen.queryByTestId('connection-stages')).toBeNull();
    });
  });
  describe('SPEC 0058: quick access and Sensores card', () => {
    const tiles = (): string[] => screen.queryAllByTestId(/^home-quick-tile-/).map((n) => String(n.props.testID).replace('home-quick-tile-', ''));
    const lastRefs = (): string[] => (mockLiveArgs.at(-1)?.[0] as string[]) ?? [];
    const lastEnabled = (): boolean => mockLiveArgs.at(-1)?.[3] as boolean;

    beforeEach(() => {
      mockLiveArgs.length = 0;
      mockExplorerItems = [];
      useExplorerFavorites.setState({ favorites: ['PID:0C', 'DID:0030@7E1'], hydrated: true });
      mockCatalog = {
        sensors: [identifiedFixture('PID', '0C'), identifiedFixture('PID', '05'), identifiedFixture('PID', '42'), identifiedFixture('PID', '0F')],
        source: 'discovery',
        ready: true
      };
    });

    it('favourite tiles: engine codes with a formula only, polled in the same tick as the rest', () => {
      useDeviceStore.setState({ connectionStatus: 'connected' });
      mockReadings = { 'PID:0C': { did: 'PID:0C', value: 812, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };
      render(<HomeScreen />);
      expect(tiles()).toEqual(['PID:0C']);
      expect(screen.getByTestId('home-quick-value-PID:0C').props.children).toBe('812 rpm');
      expect(screen.getByTestId('home-quick-state-PID:0C').props.children).toMatch(/No disponible|Correcto|Revisar|Problema/);
      expect(lastRefs()).toEqual(expect.arrayContaining(['PID:0C', 'PID:42', 'PID:05', ...mockPinned]));
      expect(lastRefs()).not.toContain('DID:0030@7E1');
      expect(lastEnabled()).toBe(true);
    });

    it('presets: only those with codes on this car; a chip switches the tiles without touching favourites', () => {
      render(<HomeScreen />);
      expect(screen.getByTestId('home-quick-chip-temperatures')).toBeTruthy();
      expect(screen.getByTestId('home-quick-chip-start_battery')).toBeTruthy();
      expect(screen.queryByTestId('home-quick-chip-consumption')).toBeNull();
      fireEvent.press(screen.getByTestId('home-quick-chip-temperatures'));
      expect(tiles()).toEqual(['PID:05', 'PID:0F']);
      expect(lastRefs()).toEqual(expect.arrayContaining(['PID:05', 'PID:0F']));
      expect(useExplorerFavorites.getState().favorites).toEqual(['PID:0C', 'DID:0030@7E1']);
    });

    it('does not poll when disconnected and says why the tiles are empty', () => {
      render(<HomeScreen />);
      expect(lastEnabled()).toBe(false);
      expect(screen.getByTestId('home-quick-offline')).toBeTruthy();
      expect(screen.getByTestId('home-quick-value-PID:0C').props.children).toBe('—');
    });

    it('no favourites → hint; star on a tile toggles the shared favourites', () => {
      useExplorerFavorites.setState({ favorites: [], hydrated: true });
      render(<HomeScreen />);
      expect(screen.getByTestId('home-quick-empty')).toBeTruthy();
      fireEvent.press(screen.getByTestId('home-quick-chip-start_battery'));
      fireEvent.press(screen.getByTestId('home-quick-star-PID:42'));
      expect(useExplorerFavorites.getState().favorites).toEqual(['PID:42']);
    });

    it('Sensores card: counters from the discovery open Sensores filtered', async () => {
      mockExplorerItems = buildExplorerItems(
        [
          DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 2, sampleBytes: [1, 2] }),
          DiscoveredCode.create({ kind: 'DID', id: '0020', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 })
        ],
        catalogIndex()
      );
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.getByTestId('home-sensors-total').props.children).toBe(2);
      expect(screen.getByTestId('home-sensors-protected').props.accessibilityLabel).toMatch(/^1 Protegidos/);
      fireEvent.press(screen.getByTestId('home-sensors-protected'));
      expect(navigation.navigate).toHaveBeenCalledWith('Explorer', { filter: 'protected', segment: 'sensors' });
      fireEvent.press(screen.getByTestId('home-open-explorer'));
      expect(navigation.navigate).toHaveBeenCalledWith('Explorer', { segment: 'sensors' });
    });

    it('«Ver todos mis favoritos» opens Sensores on the favourites filter', () => {
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);
      fireEvent.press(screen.getByTestId('home-quick-see-favorites'));
      expect(navigation.navigate).toHaveBeenCalledWith('Explorer', { filter: 'favorites', segment: 'sensors' });
    });
  });
});
