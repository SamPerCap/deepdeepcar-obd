/**
 * SPEC 0034 (contract §8.6) — TelemetryAdvancedScreen.tsx REWRITTEN:
 * catalog-driven view (useIdentifiedCatalog: persisted discovery x
 * catalog 0032, VAG fallback with notice) + category filter chips +
 * pin/unpin per row (canonical refs) + chart modal for vizKind
 * 'line' + section of unidentified codes (RF2). usePinnedWidgets,
 * useLiveReadings and useIdentifiedCatalog are mocked — SQLite/timers are
 * covered by their own test files (usePinnedWidgets.test.tsx,
 * useLiveReadings.test.ts, identified_catalog.test.ts,
 * useIdentifiedCatalog.test.ts).
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockToggle = jest.fn();
let mockPinned: string[] = ['DID:0093', 'DID:0001', 'DID:0002'];
jest.mock('@/hooks/usePinnedWidgets', () => ({
  usePinnedWidgets: () => ({ pinned: mockPinned, toggle: mockToggle, ready: true })
}));

/**
 * Stable reference — must NOT be a fresh `{}` literal per call. The screen's
 * own `useEffect(() => {...}, [readings, identifiedRefs])` depends on this by
 * reference; a new object every render makes that effect fire forever
 * (setHistory -> re-render -> new mock object -> effect fires again), hanging
 * the test.
 */
const mockReadings = {};
const mockUseLiveReadings = jest.fn((..._a: unknown[]) => mockReadings);
jest.mock('@/hooks/useLiveReadings', () => ({
  useLiveReadings: (...a: unknown[]) => mockUseLiveReadings(...a)
}));

let mockCatalog: { sensors: readonly IdentifiedSensor[]; source: 'discovery' | 'fallback'; ready: boolean };
jest.mock('@/hooks/useIdentifiedCatalog', () => ({
  useIdentifiedCatalog: () => mockCatalog
}));

import { TelemetryAdvancedScreen } from './TelemetryAdvancedScreen';
import { fallbackVagSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor, IdentifiedKnownSensor, UnidentifiedSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { act } from '@testing-library/react-native';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';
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

function unknownFixture(kind: CodeKind, code: string, sampleBytes: number[]): UnidentifiedSensor {
  return {
    kind,
    code,
    ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: sampleBytes.length,
    sampleBytes,
    identified: false
  };
}

const DISCOVERY_SENSORS: IdentifiedSensor[] = [
  identifiedFixture('PID', '0C'),
  identifiedFixture('PID', '0D'),
  identifiedFixture('DID', '0093'),
  unknownFixture('PID', 'AB', [0x01, 0x02])
];

describe('TelemetryAdvancedScreen (SPEC 0034)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPinned = ['DID:0093', 'DID:0001', 'DID:0002'];
    mockCatalog = { sensors: fallbackVagSensors(), source: 'fallback', ready: true };
  });

  it('CA2: without discovery lists the VAG fallback with the notice, without crashing', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('telemetry-advanced-screen')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0093')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0001')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0002')).toBeTruthy();
    expect(screen.getByTestId('adv-discovery-notice')).toBeTruthy();
    expect(screen.queryByTestId('adv-unidentified-section')).toBeNull();
  });

  it('CA1: with discovery lists identified ones with category and the unknown one as "Sin identificar"', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('adv-row-PID:0C')).toBeTruthy();
    expect(screen.getByTestId('adv-row-PID:0C-category').props.children).toBe('Motor');
    expect(screen.getByTestId('adv-row-PID:0D')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0093')).toBeTruthy();
    expect(screen.getByTestId('adv-unknown-PID-AB')).toBeTruthy();
    expect(screen.getByTestId('adv-unknown-PID-AB-label').props.children).toBe('PID AB');
    expect(screen.getByTestId('adv-unknown-PID-AB-payload').props.children).toBe('01 02');
    expect(screen.getByTestId('adv-unknown-PID-AB-status').props.children).toBe('Sin identificar');
    expect(screen.queryByTestId('adv-discovery-notice')).toBeNull();
  });

  it('SPEC 0068: the search filters rows as you type and says «Ningún sensor coincide»', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    fireEvent.changeText(screen.getByTestId('adv-search'), 'velocidad');
    expect(screen.getByTestId('adv-row-PID:0D')).toBeTruthy();
    expect(screen.queryByTestId('adv-row-PID:0C')).toBeNull();
    fireEvent.changeText(screen.getByTestId('adv-search'), 'climatizacion');
    expect(screen.getByTestId('adv-row-DID:0093')).toBeTruthy();
    expect(screen.queryByTestId('adv-row-PID:0D')).toBeNull();
    fireEvent.changeText(screen.getByTestId('adv-search'), 'zzzz');
    expect(screen.getByTestId('adv-no-results').props.children).toBe('Ningún sensor coincide');
    fireEvent.changeText(screen.getByTestId('adv-search'), '');
    expect(screen.getByTestId('adv-row-PID:0C')).toBeTruthy();
    expect(screen.queryByTestId('adv-no-results')).toBeNull();
  });

  it('chips derive from the catalog categories and filter rows (RF2)', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('adv-filter-Todos')).toBeTruthy();
    expect(screen.getByTestId('adv-filter-Motor')).toBeTruthy();
    expect(screen.getByTestId('adv-filter-Vehículo')).toBeTruthy();
    expect(screen.getByTestId('adv-filter-Climatización')).toBeTruthy();

    fireEvent.press(screen.getByTestId('adv-filter-Motor'));

    expect(screen.getByTestId('adv-row-PID:0C')).toBeTruthy();
    expect(screen.queryByTestId('adv-row-PID:0D')).toBeNull();
    expect(screen.queryByTestId('adv-row-DID:0093')).toBeNull();
  });

  it('the unidentified section is not affected by the category filter', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-filter-Motor'));

    expect(screen.getByTestId('adv-unknown-PID-AB')).toBeTruthy();
  });

  it('pinning an identified sensor calls toggle with its canonical ref (RF2/CA3-adj)', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    mockPinned = ['DID:0093', 'DID:0001'];
    render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-pin-PID:0C'));

    expect(mockToggle).toHaveBeenCalledWith('PID:0C');
  });

  it('disables pinning when the limit is reached', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    mockPinned = ['DID:0093', 'DID:0001', 'PID:0D'];
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('adv-pin-PID:0C').props.accessibilityState?.disabled).toBe(true);
  });

  it('the unknown one offers neither viz nor pinning', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-pin-PID:AB')).toBeNull();
    expect(screen.queryByTestId('adv-viz-PID:AB')).toBeNull();
  });

  it('opens and closes the chart modal for a line sensor (VAG fallback: DID:0001)', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-chart-modal')).toBeNull();

    fireEvent.press(screen.getByTestId('adv-expand-DID:0001'));
    expect(screen.getByTestId('adv-chart-modal')).toBeTruthy();
    // SPEC 0056: what the sensor is and its typical value (no thresholds -> hand-written).
    expect(screen.getByText(/Corriente que la centralita manda a la válvula/)).toBeTruthy();
    expect(screen.getByText(/Valor normal: Cerca de 0 mA/)).toBeTruthy();

    fireEvent.press(screen.getByTestId('adv-chart-close'));
    expect(screen.queryByTestId('adv-chart-modal')).toBeNull();
  });

  it('does not offer Ampliar for gauge/boolean', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-expand-DID:0093')).toBeNull();
    expect(screen.queryByTestId('adv-expand-DID:0002')).toBeNull();
  });

  it('unmounts cleanly with the modal open', () => {
    const { unmount } = render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-expand-DID:0001'));
    expect(() => unmount()).not.toThrow();
  });

  describe('Audit P1-16/P1-17', () => {
    afterEach(() =>
      act(() => {
        useDrivingStore.getState().reset();
        useCopilotStore.setState({ enabled: false });
      })
    );

    it('the list is a FlatList and at most only the initial rows are polled', () => {
      mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
      render(<TelemetryAdvancedScreen />);
      const polled = mockUseLiveReadings.mock.calls.at(-1)![0] as string[];
      expect(polled.length).toBeGreaterThan(0);
      expect(polled.length).toBeLessThanOrEqual(6);
    });

    it('while driving shows only 3 large values, no list or filters, and polls only those', () => {
      act(() => useDrivingStore.getState().updateSpeed(80));
      render(<TelemetryAdvancedScreen />);
      expect(screen.getByTestId('adv-driving-view')).toBeTruthy();
      expect(screen.queryByTestId('adv-sensor-list')).toBeNull();
      expect(screen.queryByTestId('adv-filters')).toBeNull();
      const polled = mockUseLiveReadings.mock.calls.at(-1)![0] as string[];
      expect(polled).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);
      expect(screen.getByTestId('adv-driving-DID:0093')).toBeTruthy();
      expect(screen.getByTestId('adv-copilot')).toBeTruthy();
    });

    it('SPEC 0068: a pinned gear reads «2ª» in the driving view, without the «marcha» unit', () => {
      mockPinned = ['DID:14CB'];
      mockCatalog = { sensors: [identifiedFixture('DID', '14CB')], source: 'discovery', ready: true };
      // Stable object: a fresh literal per call would re-trigger the history effect forever.
      const gearReadings = { 'DID:14CB': { did: 'DID:14CB', value: 2, unit: 'marcha', withinRange: true, range: [0, 255] } };
      mockUseLiveReadings.mockImplementation(() => gearReadings);
      try {
        act(() => useDrivingStore.getState().updateSpeed(80));
        render(<TelemetryAdvancedScreen />);
        const text = JSON.stringify(screen.getByTestId('adv-driving-DID:14CB-value').props.children);
        expect(text).toContain('2ª');
        expect(text).not.toContain('marcha');
      } finally {
        mockUseLiveReadings.mockImplementation(() => mockReadings);
      }
    });

    it('SPEC 0060: co-pilot mode while driving shows the full list, with the toggle on top', () => {
      mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
      act(() => useDrivingStore.getState().updateSpeed(80));
      render(<TelemetryAdvancedScreen />);
      fireEvent.press(screen.getByTestId('adv-copilot'));
      expect(screen.queryByTestId('adv-driving-view')).toBeNull();
      expect(screen.getByTestId('adv-sensor-list')).toBeTruthy();
      expect(screen.getByTestId('adv-filters')).toBeTruthy();
      expect(screen.getByTestId('adv-copilot').props.accessibilityState).toMatchObject({ checked: true });
    });
  });
  it('SPEC 0058: the star on a row toggles the shared favourites', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    useExplorerFavorites.setState({ favorites: [], hydrated: true });
    render(<TelemetryAdvancedScreen />);
    fireEvent.press(screen.getByTestId('adv-star-PID:0C'));
    expect(useExplorerFavorites.getState().favorites).toEqual(['PID:0C']);
    expect(screen.getByTestId('adv-star-PID:0C').props.accessibilityState).toMatchObject({ selected: true });
  });
});
