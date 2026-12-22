/**
 * SPEC 0074 — «En vivo» (route `Home`), rewriting the Home suite (SPECs 0025-0058, 0072): status line,
 * trip card and the pinned sensors when connected; one connect card when not; the driving panel
 * while driving. `useLiveReadings`, `useConnection` and the catalog are mocked; the pins use the real
 * store with a mocked repository; the driving panel is a stub (its own suite covers it).
 */
const mockReconnect = jest.fn();
jest.mock('@/hooks/useConnection', () => ({
  useConnection: () => ({ error: null, reconnect: mockReconnect })
}));
const mockConnectOffline = jest.fn();
jest.mock('@/services/offline_connect', () => ({ connectOffline: (a: string, n: string) => mockConnectOffline(a, n) }));
jest.mock('@/services/live_pins_repository', () => ({
  loadLivePins: jest.fn(async () => ({ large: [], small: [] })),
  saveLivePins: jest.fn(async () => undefined)
}));

let mockReadings: Record<string, SensorReadingResponseDTO | null> = {};
const mockLiveArgs: unknown[][] = [];
jest.mock('@/hooks/useLiveReadings', () => ({
  useLiveReadings: (...a: unknown[]) => {
    mockLiveArgs.push(a);
    return mockReadings;
  }
}));
let mockCatalog: { sensors: readonly IdentifiedSensor[]; source: 'discovery' | 'fallback'; ready: boolean };
jest.mock('@/hooks/useIdentifiedCatalog', () => ({ useIdentifiedCatalog: () => mockCatalog }));
jest.mock('@/components/DrivingPanel', () => {
  const { Text } = jest.requireActual('react-native');
  return { DrivingPanel: () => <Text testID="driving-panel">driving</Text> };
});

import React from 'react';
import { render, screen, fireEvent, act, within } from '@testing-library/react-native';
import { HomeScreen } from './HomeScreen';
import { useDeviceStore, type ConnectionStatus } from '@/store/device_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';
import { useLivePinsStore } from '@/store/live_pins_store';
import { fallbackVagSensors, type IdentifiedSensor, type IdentifiedKnownSensor } from '@/lib/identify_codes';
import { HOME_POLL_BUDGET } from '@/lib/quick_access';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { HomeScreenProps } from '@/navigation/types';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} is not in catalog 0032`);
  return { kind, code, ecuAddress: '7E0', label: `PID ${code}`, payloadLength: 0, sampleBytes: [], identified: true, definition };
}

const LARGE = ['DID:0093', 'DID:0001', 'DID:0002'];
const CONN_PILL_LABEL_BY_STATUS: Record<ConnectionStatus, string> = {
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace'
};

const makeNavigation = (): HomeScreenProps['navigation'] => ({ navigate: jest.fn() }) as unknown as HomeScreenProps['navigation'];
const lastRefs = (): string[] => (mockLiveArgs.at(-1)?.[0] as string[]) ?? [];
const lastEnabled = (): boolean => mockLiveArgs.at(-1)?.[3] as boolean;
const tiles = (): string[] => screen.queryAllByTestId(/^home-quick-tile-/).map((n) => String(n.props.testID).replace('home-quick-tile-', ''));
const connect = (): void => useDeviceStore.setState({ connectionStatus: 'connected' });

beforeEach(() => {
  mockReadings = {};
  mockLiveArgs.length = 0;
  mockCatalog = { sensors: fallbackVagSensors(), source: 'fallback', ready: true };
  useLivePinsStore.setState({ large: [...LARGE], small: [], hydrated: true });
});

afterEach(() => {
  useDeviceStore.setState({ connectionStatus: 'disconnected', offlineDemo: false, connectionProgress: null, activeSession: null });
  useHealthReportStore.getState().reset();
  useDrivingStore.setState({ driving: false });
  useCopilotStore.setState({ enabled: false });
  jest.clearAllMocks();
});

describe('En vivo — header and connection (SPEC 0025, 0074)', () => {
  it('shows the AppHeader brand', () => {
    render(<HomeScreen />);
    expect(screen.getByText('DeepDeepCar')).toBeTruthy();
  });

  it.each(Object.keys(CONN_PILL_LABEL_BY_STATUS) as ConnectionStatus[])('reflects connectionStatus="%s" in the header pill', (status) => {
    useDeviceStore.setState({ connectionStatus: status });
    render(<HomeScreen />);
    expect(screen.getByTestId('conn-pill-label').props.children).toBe(CONN_PILL_LABEL_BY_STATUS[status]);
  });

  it('disconnected: one connect card, no status, trip or pins; polling off', () => {
    render(<HomeScreen />);
    expect(screen.getByTestId('home-connect')).toBeTruthy();
    expect(screen.queryByTestId('live-status')).toBeNull();
    expect(screen.queryByTestId('telemetry-widget-grid')).toBeNull();
    expect(screen.queryByTestId('home-quick-access')).toBeNull();
    expect(lastEnabled()).toBe(false);
  });

  it('Conectar calls the real reconnect (CA6); Emparejar opens Devices; demo connects offline', () => {
    const navigation = makeNavigation();
    render(<HomeScreen navigation={navigation} />);
    fireEvent.press(screen.getByTestId('home-action-connect'));
    expect(mockReconnect).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('home-action-pair'));
    expect(navigation.navigate).toHaveBeenCalledWith('Devices');
    fireEvent.press(screen.getByTestId('home-action-try-demo'));
    expect(mockConnectOffline).toHaveBeenCalledWith('DEMO', expect.any(String));
  });

  it('the simulator list left En vivo (it lives in Ajustes → Grabación y demo)', () => {
    render(<HomeScreen />);
    expect(screen.queryByTestId('home-toggle-sim')).toBeNull();
  });

  it('connection stages: Reintentar repeats the last attempt', () => {
    render(<HomeScreen />);
    fireEvent.press(screen.getByTestId('home-action-try-demo'));
    act(() => {
      useDeviceStore.setState({ connectionStatus: 'disconnected', connectionProgress: { stage: 'ecu_detected', failure: new Error('NO DATA') } });
    });
    expect(screen.getByTestId('connection-failure-cause').props.children).toMatch(/La centralita no devolvió datos/);
    fireEvent.press(screen.getByTestId('connection-retry'));
    expect(mockConnectOffline).toHaveBeenCalledTimes(2);
  });

  it('DEMO badge in the header during an offline session', () => {
    useDeviceStore.setState({ connectionStatus: 'connected', offlineDemo: true });
    render(<HomeScreen />);
    expect(screen.getByTestId('demo-badge')).toBeTruthy();
  });
});

describe('En vivo — connected (SPEC 0074 AC4)', () => {
  it('order: status line, trip card, large widgets, small tiles; vehicle card and actions left', () => {
    connect();
    render(<HomeScreen />);
    const ids = screen
      .UNSAFE_root.findAll((n: { props: { testID?: unknown } }) => typeof n.props.testID === 'string' && ['live-status', 'trip-log-card', 'telemetry-widget-grid', 'home-quick-access'].includes(n.props.testID))
      .map((n: { props: { testID?: unknown } }) => n.props.testID as string);
    expect([...new Set(ids)]).toEqual(['live-status', 'trip-log-card', 'telemetry-widget-grid', 'home-quick-access']);
    expect(screen.queryByTestId('vehicle-name')).toBeNull();
    expect(screen.queryByTestId('home-action-read-faults')).toBeNull();
    expect(screen.queryByTestId('home-sensor-catalog')).toBeNull();
  });

  it('status line: fault state in words + battery and coolant; tap opens Coche → Averías', () => {
    connect();
    useHealthReportStore.getState().set('dtc', {
      dtcs: [{ code: 'P0301', system: 'P', generic: true, status: 'stored', description: 'Fallo de encendido cilindro 1', severity: 'high', known: true }],
      freezeFrame: null,
      errors: []
    });
    mockReadings = { 'PID:42': { did: 'PID:42', value: 14.2, unit: 'V', withinRange: true, range: [0, 65.535] } };
    const navigation = makeNavigation();
    render(<HomeScreen navigation={navigation} />);
    expect(screen.getByTestId('home-faults-state').props.children).toBe('✕ Problema');
    expect(screen.getByTestId('home-faults-title').props.children).toBe('1 avería confirmada');
    expect(screen.getByTestId('live-health-battery').props.children).toBe('Batería 14.2 V');
    expect(screen.getByTestId('live-health-coolant').props.children).toBe('Refrigerante —');
    fireEvent.press(screen.getByTestId('live-status'));
    expect(navigation.navigate).toHaveBeenCalledWith('Health', { segment: 'faults' });
  });

  it('U6: an out-of-range health value says so in words; fallback catalog shows the discovery notice', () => {
    connect();
    mockReadings = { 'PID:05': { did: 'PID:05', value: 121, unit: '°C', withinRange: true, range: [-40, 215] } };
    render(<HomeScreen />);
    expect(screen.getByTestId('live-health-coolant').props.children).toBe('Refrigerante 121 °C ✕ Problema');
    expect(screen.getByTestId('home-discovery-notice')).toBeTruthy();
  });

  it('without a read: «No disponible», never a fixed «Todo en rango»', () => {
    connect();
    render(<HomeScreen />);
    expect(screen.getByTestId('home-faults-state').props.children).toBe('? No disponible');
    expect(screen.queryByText(/Todo en rango/)).toBeNull();
  });

  it('large pins render as widgets; a widget opens the one detail', () => {
    connect();
    const navigation = makeNavigation();
    render(<HomeScreen navigation={navigation} />);
    for (const ref of LARGE) expect(screen.getByTestId(`telemetry-widget-${ref}`)).toBeTruthy();
    fireEvent.press(screen.getByTestId('telemetry-widget-DID:0093-open'));
    expect(navigation.navigate).toHaveBeenCalledWith('Dashboard', { ref: 'DID:0093' });
  });

  it('small pins with a formula become tiles, polled in the same tick; «Ver todos los fijados» opens Sensores', () => {
    connect();
    useLivePinsStore.setState({ large: [...LARGE], small: ['PID:0C', 'DID:0030@7E1'], hydrated: true });
    mockReadings = { 'PID:0C': { did: 'PID:0C', value: 812, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };
    const navigation = makeNavigation();
    render(<HomeScreen navigation={navigation} />);
    expect(tiles()).toEqual(['PID:0C']);
    expect(screen.getByTestId('home-quick-value-PID:0C').props.children).toBe('812 rpm');
    expect(lastRefs()).toEqual(expect.arrayContaining(['PID:0C', 'PID:42', 'PID:05', ...LARGE]));
    expect(lastEnabled()).toBe(true);
    fireEvent.press(screen.getByTestId('home-quick-see-favorites'));
    expect(navigation.navigate).toHaveBeenCalledWith('Explorer', { filter: 'favorites', segment: 'sensors' });
  });

  it('a tile pin unpins it from En vivo', () => {
    connect();
    useLivePinsStore.setState({ large: [], small: ['PID:0C'], hydrated: true });
    render(<HomeScreen />);
    fireEvent.press(screen.getByTestId('home-quick-pin-PID:0C'));
    expect(useLivePinsStore.getState().small).toEqual([]);
    expect(screen.getByTestId('home-quick-empty')).toBeTruthy();
  });

  it(`AC3: 3 large + 6 small pinned → at most ${HOME_POLL_BUDGET} refs in the single loop`, () => {
    connect();
    useLivePinsStore.setState({ large: ['PID:0C', 'PID:0D', 'PID:04'], small: ['PID:0F', 'PID:10', 'PID:11', 'PID:5E', 'PID:2F', 'PID:46'], hydrated: true });
    render(<HomeScreen />);
    expect(new Set(lastRefs()).size).toBeLessThanOrEqual(HOME_POLL_BUDGET);
    expect(lastRefs()).toHaveLength(HOME_POLL_BUDGET);
    expect(new Set(mockLiveArgs.map((a) => a[0])).size).toBeGreaterThan(0);
  });

  it('presets switch the tiles without touching the pins', () => {
    connect();
    mockCatalog = {
      sensors: [identifiedFixture('PID', '0C'), identifiedFixture('PID', '05'), identifiedFixture('PID', '42'), identifiedFixture('PID', '0F')],
      source: 'discovery',
      ready: true
    };
    useLivePinsStore.setState({ large: [], small: ['PID:0C'], hydrated: true });
    render(<HomeScreen />);
    fireEvent.press(screen.getByTestId('home-quick-chip-temperatures'));
    expect(tiles()).toEqual(['PID:05', 'PID:0F']);
    expect(useLivePinsStore.getState().small).toEqual(['PID:0C']);
  });
});

describe('En vivo — driving (SPEC 0074 AC4, R8)', () => {
  it('driving: driving panel + trip card, this screen does not poll', () => {
    connect();
    useDrivingStore.setState({ driving: true });
    render(<HomeScreen />);
    expect(screen.getByTestId('driving-panel')).toBeTruthy();
    expect(screen.getByTestId('trip-log-card')).toBeTruthy();
    expect(screen.queryByTestId('telemetry-widget-grid')).toBeNull();
    expect(mockLiveArgs.every((a) => a[3] === false)).toBe(true);
  });

  it('driving: panel and trip card share one scroll, so neither can cover the other', () => {
    connect();
    useDrivingStore.setState({ driving: true });
    render(<HomeScreen />);
    const scroll = within(screen.getByTestId('driving-scroll'));
    expect(scroll.getByTestId('driving-panel')).toBeTruthy();
    expect(scroll.getByTestId('trip-log-card')).toBeTruthy();
  });

  it('co-pilot on: the full page and polling', () => {
    connect();
    useDrivingStore.setState({ driving: true });
    useCopilotStore.setState({ enabled: true });
    render(<HomeScreen />);
    expect(screen.queryByTestId('driving-panel')).toBeNull();
    expect(screen.getByTestId('telemetry-widget-grid')).toBeTruthy();
    expect(lastEnabled()).toBe(true);
  });
});
