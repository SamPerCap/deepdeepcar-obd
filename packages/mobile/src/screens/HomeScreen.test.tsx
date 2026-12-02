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
 * SPEC 0034 (contract §8.5) — el bloque `SensorMenu` se sustituye por el
 * panel "Sensores del vehículo" respaldado por `useIdentifiedCatalog`
 * (mockeado, igual patrón que usePinnedWidgets/useLiveReadings). Los pins y
 * testIDs de grid pasan a refs canónicas ('DID:0093'…). El botón de
 * diagnóstico cambia de texto (RF6, mismo testID/navegación). Se eliminan
 * los 2 casos de SensorMenu (componente borrado, navegación por-sensor
 * diferida a SPEC 0035); el resto de SPEC 0025/0026/0028/0029 se conserva.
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
jest.mock('@/hooks/useLiveReadings', () => ({
  useLiveReadings: () => mockReadings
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

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} no está en el catálogo 0032`);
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

  describe('bloque C (auditoría 2026-11-29)', () => {
    it('U1: no muestra un coche fijo ni «Todo en rango» sin haber leído', () => {
      render(<HomeScreen />);
      expect(screen.queryByText('Seat Ibiza 6F')).toBeNull();
      expect(screen.queryByText(/Todo en rango/)).toBeNull();
      expect(screen.getByTestId('vehicle-name').props.children).toBe('Vehículo sin identificar');
      expect(screen.getByTestId('home-faults-title').props.children).toBe('Aún no has leído el coche');
      expect(screen.getByTestId('home-faults-state').props.children).toBe('? No disponible');
      expect(screen.queryByTestId('vehicle-wireframe-image')).toBeNull();
    });

    it('U1: refleja el VIN, el testigo y las averías leídas', () => {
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

    it('U1: tarjetas de salud con lectura real (PID 42 / PID 05)', () => {
      mockReadings = {
        'PID:42': { did: 'PID:42', value: 14.2, unit: 'V', withinRange: true, range: [0, 65.535] },
        'PID:05': { did: 'PID:05', value: 121, unit: '°C', withinRange: true, range: [-40, 215] }
      };
      render(<HomeScreen />);
      expect(screen.getByTestId('health-card-battery-value').props.children).toBe('14.2');
      expect(screen.getByTestId('health-card-coolant-status').props.children).toBe('✕ Problema');
    });

    it('P1-12: sin «Probar conexión» ni «Borrar códigos DTC» en Home', () => {
      render(<HomeScreen />);
      expect(screen.queryByTestId('home-diagnostic-button')).toBeNull();
      expect(screen.queryByTestId('home-action-clear-dtc')).toBeNull();
      expect(screen.queryByText(/Borrar códigos/)).toBeNull();
    });

    it('U2: conectado, «Leer averías» lanza la lectura rápida en un toque', async () => {
      mockQuickRead.mockResolvedValue(undefined);
      useDeviceStore.setState({ connectionStatus: 'connected' });
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-read-faults'));
      });
      expect(mockQuickRead).toHaveBeenCalledTimes(1);
    });

    it('U2/U4: un fallo de lectura se muestra humanizado, no en crudo', async () => {
      mockQuickRead.mockRejectedValue(new Error('ELM327: NO DATA'));
      useDeviceStore.setState({ connectionStatus: 'connected' });
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-read-faults'));
      });
      expect(screen.getByTestId('home-error').props.children).toMatch(/no devolvió datos/);
    });

    it('U2: chequeo y segunda mano a un toque llevan a Salud', () => {
      useDeviceStore.setState({ connectionStatus: 'connected' });
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);
      fireEvent.press(screen.getByTestId('home-action-health-check'));
      fireEvent.press(screen.getByTestId('home-action-used-car'));
      expect(navigation.navigate).toHaveBeenNthCalledWith(1, 'Health');
      expect(navigation.navigate).toHaveBeenNthCalledWith(2, 'Health');
    });

    it('paso 2: la barra inferior la pone el navegador, no Home', () => {
      render(<HomeScreen navigation={makeNavigation()} />);
      expect(screen.queryByTestId('main-nav')).toBeNull();
    });

    it('U3: sin adaptador, «Probar sin adaptador» conecta la demo', async () => {
      mockConnectOffline.mockResolvedValue(undefined);
      render(<HomeScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('home-action-try-demo'));
      });
      expect(mockConnectOffline).toHaveBeenCalledWith('DEMO', 'Demo (replay)');
    });

    it('U3: los escenarios del simulador están a un toque desde Home', async () => {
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

    it('U3: distintivo DEMO en la cabecera durante una sesión offline', () => {
      useDeviceStore.setState({ connectionStatus: 'connected', offlineDemo: true });
      render(<HomeScreen />);
      expect(screen.getByTestId('demo-badge')).toBeTruthy();
      expect(screen.queryByTestId('home-action-try-demo')).toBeNull();
    });
  });

  describe('telemetry widget grid (SPEC 0026 RF5)', () => {
    it('mounts the grid with the 3 pinned sensors (refs canónicas, SPEC 0034)', () => {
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

  describe('catálogo de sensores en Home (SPEC 0034 RF3)', () => {
    it('muestra el contador de sensores identificados y el aviso de descubrimiento en fallback (CA2)', () => {
      render(<HomeScreen />);

      expect(screen.getByTestId('home-sensor-catalog')).toBeTruthy();
      expect(screen.getByTestId('home-sensor-catalog-count').props.children).toBe(3);
      expect(screen.getByTestId('home-discovery-notice')).toBeTruthy();
    });

    it('oculta el aviso cuando el catálogo viene de un descubrimiento real', () => {
      mockCatalog = { sensors: [identifiedFixture('PID', '0C')], source: 'discovery', ready: true };
      render(<HomeScreen />);

      expect(screen.queryByTestId('home-discovery-notice')).toBeNull();
      expect(screen.getByTestId('home-sensor-catalog-count').props.children).toBe(1);
    });

    it('el botón destacado navega a TelemetryAdvanced', () => {
      const navigation = makeNavigation();
      render(<HomeScreen navigation={navigation} />);

      fireEvent.press(screen.getByTestId('home-open-telemetry'));

      expect(navigation.navigate).toHaveBeenCalledWith('TelemetryAdvanced');
    });

    it('CA3: un PID estándar anclado renderiza su widget con lectura viva (mockeada)', () => {
      mockPinned = ['PID:0C'];
      mockReadings = { 'PID:0C': { did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };
      render(<HomeScreen />);

      const card = screen.getByTestId('telemetry-widget-PID:0C');
      expect(within(card).getByTestId('gauge')).toBeTruthy();
    });
  });

  describe('etapas de conexión (UI paso 5a)', () => {
    it('mientras conecta muestra la secuencia con la etapa en curso', () => {
      useDeviceStore.setState({ connectionStatus: 'connecting', connectionProgress: { stage: 'protocol', failure: null } });
      render(<HomeScreen />);
      expect(screen.getByTestId('connection-stages')).toBeTruthy();
      expect(screen.getByLabelText('Adaptador conectado: hecho')).toBeTruthy();
      expect(screen.getByLabelText('Identificando protocolo: en curso')).toBeTruthy();
      expect(screen.queryByTestId('connection-retry')).toBeNull();
    });

    it('si falla: último paso correcto, causa clara y Reintentar repite el último intento', () => {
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

    it('conectado sin fallo: la tarjeta desaparece', () => {
      useDeviceStore.setState({ connectionStatus: 'connected', connectionProgress: { stage: 'ready', failure: null } });
      render(<HomeScreen />);
      expect(screen.queryByTestId('connection-stages')).toBeNull();
    });
  });
});
