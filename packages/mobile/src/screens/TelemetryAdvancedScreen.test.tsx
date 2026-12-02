/**
 * SPEC 0034 (contract §8.6) — TelemetryAdvancedScreen.tsx REESCRITO:
 * vista catálogo-dirigida (useIdentifiedCatalog: descubrimiento persistido ×
 * catálogo 0032, fallback VAG con aviso) + chips de filtro por categoría +
 * anclar/desanclar por fila (refs canónicas) + modal de gráfica para vizKind
 * 'line' + sección de códigos sin identificar (RF2). usePinnedWidgets,
 * useLiveReadings y useIdentifiedCatalog están mockeados — SQLite/timers los
 * cubren sus propios test files (usePinnedWidgets.test.tsx,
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

  it('CA2: sin descubrimiento lista el fallback VAG con el aviso, sin crashear', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('telemetry-advanced-screen')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0093')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0001')).toBeTruthy();
    expect(screen.getByTestId('adv-row-DID:0002')).toBeTruthy();
    expect(screen.getByTestId('adv-discovery-notice')).toBeTruthy();
    expect(screen.queryByTestId('adv-unidentified-section')).toBeNull();
  });

  it('CA1: con descubrimiento lista identificados con categoría y el desconocido como "Sin identificar"', () => {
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

  it('los chips derivan de las categorías del catálogo y filtran filas (RF2)', () => {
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

  it('la sección de no identificados no se ve afectada por el filtro de categoría', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-filter-Motor'));

    expect(screen.getByTestId('adv-unknown-PID-AB')).toBeTruthy();
  });

  it('anclar un sensor identificado llama toggle con su ref canónica (RF2/CA3-adj)', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    mockPinned = ['DID:0093', 'DID:0001'];
    render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-pin-PID:0C'));

    expect(mockToggle).toHaveBeenCalledWith('PID:0C');
  });

  it('deshabilita el anclaje al llegar al límite', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    mockPinned = ['DID:0093', 'DID:0001', 'PID:0D'];
    render(<TelemetryAdvancedScreen />);

    expect(screen.getByTestId('adv-pin-PID:0C').props.accessibilityState?.disabled).toBe(true);
  });

  it('el desconocido no ofrece ni viz ni anclaje', () => {
    mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-pin-PID:AB')).toBeNull();
    expect(screen.queryByTestId('adv-viz-PID:AB')).toBeNull();
  });

  it('abre y cierra el modal de gráfica para un sensor line (fallback VAG: DID:0001)', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-chart-modal')).toBeNull();

    fireEvent.press(screen.getByTestId('adv-expand-DID:0001'));
    expect(screen.getByTestId('adv-chart-modal')).toBeTruthy();

    fireEvent.press(screen.getByTestId('adv-chart-close'));
    expect(screen.queryByTestId('adv-chart-modal')).toBeNull();
  });

  it('no ofrece Ampliar para gauge/boolean', () => {
    render(<TelemetryAdvancedScreen />);

    expect(screen.queryByTestId('adv-expand-DID:0093')).toBeNull();
    expect(screen.queryByTestId('adv-expand-DID:0002')).toBeNull();
  });

  it('se desmonta limpio con el modal abierto', () => {
    const { unmount } = render(<TelemetryAdvancedScreen />);

    fireEvent.press(screen.getByTestId('adv-expand-DID:0001'));
    expect(() => unmount()).not.toThrow();
  });

  describe('auditoría P1-16/P1-17', () => {
    afterEach(() => act(() => useDrivingStore.getState().reset()));

    it('la lista es una FlatList y solo se sondean como mucho las filas iniciales', () => {
      mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };
      render(<TelemetryAdvancedScreen />);
      const polled = mockUseLiveReadings.mock.calls.at(-1)![0] as string[];
      expect(polled.length).toBeGreaterThan(0);
      expect(polled.length).toBeLessThanOrEqual(6);
    });

    it('en marcha muestra solo 3 valores grandes, sin lista ni filtros, y sondea solo esos', () => {
      act(() => useDrivingStore.getState().updateSpeed(80));
      render(<TelemetryAdvancedScreen />);
      expect(screen.getByTestId('adv-driving-view')).toBeTruthy();
      expect(screen.queryByTestId('adv-sensor-list')).toBeNull();
      expect(screen.queryByTestId('adv-filters')).toBeNull();
      const polled = mockUseLiveReadings.mock.calls.at(-1)![0] as string[];
      expect(polled).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);
      expect(screen.getByTestId('adv-driving-DID:0093')).toBeTruthy();
    });
  });
});
