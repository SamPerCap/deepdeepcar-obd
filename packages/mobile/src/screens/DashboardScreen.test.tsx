/**
 * SPEC 0006 (Real-time Dashboard) — DashboardScreen smoke suite.
 * SPEC 0026 (§5.4) — REWRITE: sensor_api -> sensor_reader. Only the mocked
 * module/import target changes (`getSensorReading` -> `readSensor`); every
 * other case (value display, alert-on-out-of-range, reconnect on fetch
 * failure, LINEAR/BITFIELD parametrization) is unchanged per contract.
 * SPEC 0035 (contract §6) — REWRITE: the screen now reads via
 * `readCodeByRef` (RF5), so the mocked call target moves from `readSensor`
 * to `readCodeByRef` (both point at the same jest.fn — `readSensor` stays
 * mocked too in case any remaining path still references it). Adds two new
 * cases: a standard PID resolved via the real catalog/getDisplayMeta
 * (`sensorRef="PID:0C"`, CA1) and a raw/unidentified ref absent from the
 * catalog (`sensorRef="PID:FE"`, CA3). All prior cases keep their original
 * intention.
 */
import React from 'react';
import { render, waitFor, screen } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { colors } from '@/theme/tokens';

const mockRead = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (...a: unknown[]) => mockRead(...a),
  readSensor: (...a: unknown[]) => mockRead(...a), // in case some leftover references it
  NoActiveSessionError: class extends Error {}
}));

const mockPersist = jest.fn();
const mockHistoryMount = jest.fn();
jest.mock('@/hooks/useSensorHistory', () => ({
  useSensorHistory: (ref: string) => {
    const { useState } = jest.requireActual('react');
    useState(() => mockHistoryMount(ref));
    return { initialHistory: [], ready: true, persist: mockPersist };
  }
}));

import { DashboardScreen } from './DashboardScreen';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';

const baseReading: SensorReadingResponseDTO = {
  did: 'IDE00193',
  value: 12,
  unit: 'bar',
  withinRange: true,
  range: [5, 16]
};

describe('DashboardScreen (SPEC 0006 smoke)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('mounts without crashing', () => {
    mockRead.mockResolvedValue(baseReading);
    expect(() => render(<DashboardScreen />)).not.toThrow();
  });

  it('shows the sensor value after the first refresh (CA1)', async () => {
    mockRead.mockResolvedValue(baseReading);
    render(<DashboardScreen />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('gauge-value')).toHaveTextContent('12 bar');
    });
    // UI step 8 leftovers: the value is drawn only by the gauge (no duplicated text).
    expect(screen.queryByTestId('sensor-value')).toBeNull();
  });

  it('shows the alert banner when the reading is out of range (CA4)', async () => {
    mockRead.mockResolvedValue({ ...baseReading, value: 30, withinRange: false });
    render(<DashboardScreen sensorRef="DID:0093" />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('alert-banner')).toBeTruthy();
    });
  });

  it('shows the reconnect button when the fetch fails (e.g. NoActiveSessionError) (CA7)', async () => {
    mockRead.mockRejectedValue(new Error('No hay sesión de conexión activa.'));
    render(<DashboardScreen />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('reconnect-button')).toBeTruthy();
    });
  });

  it('another sensor on the same screen instance starts clean: no value or history of the previous one', async () => {
    mockRead.mockResolvedValue({ ...baseReading, value: 12 });
    const view = render(<DashboardScreen sensorRef="DID:0093" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => expect(screen.getByTestId('gauge-value')).toHaveTextContent('12 bar'));

    mockRead.mockReturnValue(new Promise(() => undefined));
    view.rerender(<DashboardScreen sensorRef="PID:05" />);
    expect(screen.getByTestId('gauge-value')).not.toHaveTextContent(/12/);
    expect(mockHistoryMount.mock.calls).toEqual([['DID:0093'], ['PID:05']]);
  });

  it('persists the reading after the first refresh (SPEC 0007, CA1)', async () => {
    mockRead.mockResolvedValue(baseReading);
    render(<DashboardScreen />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(mockPersist).toHaveBeenCalledWith(baseReading);
    });
  });
});

describe('DashboardScreen (SPEC 0008 smoke — parametrized sensor)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a LINEAR mA sensor (IDE00201) without a spurious error (CA3/CA4)', async () => {
    mockRead.mockResolvedValue({
      did: 'IDE00201',
      value: 150,
      unit: 'mA',
      withinRange: true,
      range: [0, 300]
    });

    render(<DashboardScreen sensor={getDisplayMeta('IDE00201')!} />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-title').props.children).toBe('Corriente de la válvula del compresor (N280)');
      expect(screen.getByTestId('gauge')).toBeTruthy();
      expect(screen.queryByTestId('alert-banner')).toBeNull();
    });
  });

  it('renders a BITFIELD sensor (IDE00202) via BooleanIndicator, no gauge (CA5)', async () => {
    mockRead.mockResolvedValue({
      did: 'IDE00202',
      value: 1,
      unit: 'boolean',
      withinRange: true,
      range: [0, 1]
    });

    render(<DashboardScreen sensor={getDisplayMeta('IDE00202')!} />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('boolean-indicator')).toBeTruthy();
    });
    expect(screen.queryByTestId('gauge')).toBeNull();
  });
});

/**
 * SPEC 0035 (contract §6, §1, §8) — sensorRef override (RF2/RF3). Two new
 * refs exercised via the REAL catalog/getDisplayMeta (not mocked): a
 * standard PID with a formula (numeric -> LinearView/gauge, CA1) and a ref
 * absent from the catalog (meta undefined -> RawView, CA3).
 */
describe('DashboardScreen (SPEC 0035 — sensorRef override, RF2/RF3)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders a standard PID resolved by the real catalog (PID:0C -> Régimen del motor, gauge) (CA1)', async () => {
    mockRead.mockResolvedValue({
      did: 'PID:0C',
      value: 1726,
      unit: 'rpm',
      withinRange: true,
      range: [0, 16383.75]
    });

    render(<DashboardScreen sensorRef="PID:0C" />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-title').props.children).toBe('Régimen del motor');
      expect(screen.getByTestId('gauge-value')).toHaveTextContent('1726 rpm');
      expect(screen.getByTestId('gauge')).toBeTruthy();
    });
    expect(mockRead).toHaveBeenCalledWith('PID:0C');
  });

  it('coolant at 108 C: Estado Problema and danger banner (catalog thresholds)', async () => {
    mockRead.mockResolvedValue({ did: 'PID:05', value: 108, unit: '°C', withinRange: true, range: [-40, 215] });
    render(<DashboardScreen sensorRef="PID:05" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => {
      expect(screen.getByText('Estado: Problema')).toBeTruthy();
    });
    expect(screen.getByTestId('alert-banner')).toBeTruthy();
  });

  it('PID without thresholds (speed): Estado No disponible, never Correcto, no banner', async () => {
    mockRead.mockResolvedValue({ did: 'PID:0D', value: 50, unit: 'km/h', withinRange: true, range: [0, 255] });
    render(<DashboardScreen sensorRef="PID:0D" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => {
      expect(screen.getByText('Estado: No disponible')).toBeTruthy();
    });
    expect(screen.queryByText('Estado: Correcto')).toBeNull();
    expect(screen.queryByTestId('alert-banner')).toBeNull();
  });

  it('SPEC 0068: a bit-field PID (13) lists its flags, never a dial or a chart', async () => {
    mockRead.mockResolvedValue({ did: 'PID:13', value: 0x03, unit: 'flag', withinRange: true, range: [0, 255] });
    render(<DashboardScreen sensorRef="PID:13" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-bit-0')).toHaveTextContent('Banco 1, sonda 1✓ Sí');
    });
    expect(screen.getByTestId('sensor-text-view')).toBeTruthy();
    expect(screen.queryByTestId('gauge')).toBeNull();
  });

  it('SPEC 0068: gear (14CB) shows its label', async () => {
    mockRead.mockResolvedValue({ did: 'DID:14CB', value: 2, unit: 'marcha', withinRange: true, range: [0, 255] });
    render(<DashboardScreen sensorRef="DID:14CB" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => {
      expect(screen.getByTestId('dashboard-state')).toHaveTextContent('2ª');
    });
    expect(screen.queryByTestId('gauge')).toBeNull();
  });

  it('renders a raw/unidentified ref with no crash (PID:FE -> RawView, hex payload) (CA3)', async () => {
    mockRead.mockResolvedValue({
      did: 'PID:FE',
      value: 2,
      unit: '',
      withinRange: true,
      range: [0, 0],
      rawHex: '1AF8'
    });

    expect(() => render(<DashboardScreen sensorRef="PID:FE" />)).not.toThrow();

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('raw-payload').props.children).toBe('1AF8');
    });
    expect(screen.queryByTestId('gauge')).toBeNull();
  });
});

/**
 * SPEC 0027 (contract §2, §6.2) — Revlink theming (CA2). Only DashboardScreen's
 * OWN chrome (title, status text, reconnect button) is asserted here — NOT
 * Gauge/LineChart/BooleanIndicator, already retheme'd by SPEC 0026 RF7 and
 * out of scope for this SPEC. Old palette forbidden here: ['#666','#2f6fed','#fff'].
 */
describe('DashboardScreen (SPEC 0027 — Revlink theming, CA2)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('themes the title and status text on a successful reading', async () => {
    mockRead.mockResolvedValue(baseReading);
    render(<DashboardScreen />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-title')).toHaveStyle({ color: colors.fg });
    });
    expect(screen.getByText('Estado: Correcto')).toHaveStyle({ color: colors.muted });
  });

  it('themes the reconnect button (bg accentDim, label accent) when the fetch fails', async () => {
    mockRead.mockRejectedValue(new Error('No hay sesión de conexión activa.'));
    render(<DashboardScreen />);

    jest.advanceTimersByTime(600);

    await waitFor(() => {
      expect(screen.getByTestId('reconnect-button')).toHaveStyle({ backgroundColor: colors.accentDim });
    });
    expect(screen.getByText('Reconectar')).toHaveStyle({ color: colors.accent });
  });
});

describe('DashboardScreen — one detail (SPEC 0073)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });
  afterEach(() => jest.useRealTimers());

  it('shows the detail block and reads the fuel companion in the same tick', async () => {
    mockRead.mockResolvedValue({ did: 'DID:14B4', value: 21.4, unit: 'L', withinRange: true, range: [0, 100] });
    render(<DashboardScreen sensorRef="DID:14B4" />);
    expect(screen.getByTestId('sensor-detail-info')).toBeTruthy();
    jest.advanceTimersByTime(600);
    await waitFor(() => expect(mockRead).toHaveBeenCalledWith('DID:2206@714'));
  });

  it('a sensor without a fuel companion reads only itself', async () => {
    mockRead.mockResolvedValue(baseReading);
    render(<DashboardScreen sensorRef="PID:0C" />);
    jest.advanceTimersByTime(600);
    await waitFor(() => expect(mockRead).toHaveBeenCalled());
    expect(mockRead.mock.calls.every((c) => c[0] === 'PID:0C')).toBe(true);
  });
});
