/** SPEC 0046+ — health screen: disconnected state, DTC read and liability disclaimer. */
jest.mock('@/services/history_repository', () => ({ saveDtcReadEvent: jest.fn(async () => null), saveHealthCheckEvent: jest.fn(async () => null), saveReportEvent: jest.fn(async () => null) }));
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));
const mockWithTransport = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  withTransport: (...a: unknown[]) => mockWithTransport(...a),
  decodePidData: () => ({ name: 'RPM', value: 1726, unit: 'rpm' })
}));
// SPEC 0063: the per-unit fault memory and mode 06 reads are stubbed; withTransport only serves the OBD report.
const mockReadUnitDtcs = jest.fn(async (..._a: unknown[]): Promise<unknown[]> => []);
const mockReadMonitors = jest.fn(async (..._a: unknown[]): Promise<unknown> => null);
jest.mock('@/application/services/unit_dtc_service', () => ({ readUnitDtcs: (...a: unknown[]) => mockReadUnitDtcs(...a) }));
jest.mock('@/application/services/monitor_results_service', () => ({ readMonitorResults: (...a: unknown[]) => mockReadMonitors(...a) }));
jest.mock('@/services/unit_identification_repository', () => ({ loadUnitIdentifications: async () => [] }));
let mockStatus = 'connected';
jest.mock('@/store/device_store', () => ({
  useDeviceStore: (sel: (s: { connectionStatus: string }) => unknown) => sel({ connectionStatus: mockStatus })
}));
jest.mock('@/components/AppHeader', () => ({ AppHeader: () => null }));
const mockExportReport = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/services/report_export', () => ({ exportHealthReport: (...a: unknown[]) => mockExportReport(...a) }));
const mockLoadSeries = jest.fn(async () => ({}));
const mockSavePoints = jest.fn(async (..._a: unknown[]) => undefined);
jest.mock('@/services/baseline_repository', () => ({
  ...jest.requireActual('@/services/baseline_repository'),
  loadBaselineSeries: () => mockLoadSeries(),
  saveBaselinePoints: (...a: unknown[]) => mockSavePoints(...a)
}));

const mockActivate = jest.fn(async (..._a: unknown[]) => undefined);
const mockDeactivate = jest.fn();
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: (...a: unknown[]) => mockActivate(...a),
  deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...a)
}));

import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import { HealthScreen } from './HealthScreen';
import { useDrivingStore } from '@/store/driving_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { useCopilotStore } from '@/store/copilot_store';

/** SPEC 0072: the «Salud» segment of «Coche» (SPEC 0075: the default segment is «Resumen»). */
const AVERIAS = { route: { key: 'h', name: 'Health', params: { segment: 'faults' } } } as unknown as React.ComponentProps<typeof HealthScreen>;
const SALUD = { route: { key: 'h', name: 'Health', params: { segment: 'health' } } } as unknown as React.ComponentProps<typeof HealthScreen>;

beforeEach(() => {
  mockWithTransport.mockReset();
  mockReadUnitDtcs.mockReset().mockResolvedValue([]);
  mockReadMonitors.mockReset().mockResolvedValue(null);
  mockStatus = 'connected';
  useDrivingStore.getState().reset();
  useCopilotStore.setState({ enabled: false });
  useHealthReportStore.getState().reset();
});

describe('HealthScreen — DTC (SPEC 0046)', () => {
  it('disconnected: notice and disabled button', () => {
    mockStatus = 'disconnected';
    const { getByTestId } = render(<HealthScreen {...AVERIAS} />);
    expect(getByTestId('health-disconnected')).toBeTruthy();
    fireEvent.press(getByTestId('health-dtc-action'));
    expect(mockWithTransport).not.toHaveBeenCalled();
  });

  it('reads and shows DTC with severity, freeze frame and disclaimer', async () => {
    mockWithTransport.mockResolvedValue({
      dtcs: [{ code: 'P0301', status: 'stored', description: 'Fallos de encendido en el cilindro 1.', severity: 'high', known: true, system: 'P', generic: true }],
      freezeFrame: { dtc: { code: 'P0301' }, values: [{ pid: 0x0c, data: Buffer.from([0x1a, 0xf8]) }] },
      errors: []
    });
    const { getByTestId, getByText, queryByText } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-P0301')).toBeTruthy());
    expect(queryByText(/RPM: 1726 rpm/)).toBeNull(); // SPEC 0076: freeze frame collapsed
    fireEvent.press(getByTestId('health-dtc-freeze-toggle'));
    expect(getByText(/RPM: 1726 rpm/)).toBeTruthy();
    fireEvent.press(getByTestId('health-dtc-disclaimer-toggle'));
    expect(getByTestId('health-dtc-disclaimer')).toBeTruthy();
  });

  it('P1-19/U6: summary, what to do now, severity order, state word and glossary', async () => {
    mockWithTransport.mockResolvedValue({
      dtcs: [
        { code: 'P0456', status: 'stored', description: 'Fuga pequeña EVAP.', severity: 'low', known: true, system: 'P', generic: true },
        { code: 'P0301', status: 'pending', description: 'Fallos de encendido en el cilindro 1.', severity: 'high', known: true, system: 'P', generic: true }
      ],
      freezeFrame: null,
      errors: []
    });
    const { getByTestId, getAllByTestId, getByText } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-summary')).toBeTruthy());
    expect(getByTestId('health-dtc-summary').props.children).toBe('1 avería grave · 1 leve');
    expect(getByTestId('health-dtc-next-step').props.children).toMatch(/Para en cuanto sea seguro/);
    const rows = getAllByTestId(/^health-dtc-P\d+$/).map((n) => n.props.testID);
    expect(rows).toEqual(['health-dtc-P0301', 'health-dtc-P0456']);
    expect(getByText('Grave')).toBeTruthy();
    expect(getByTestId('health-dtc-P0301').props.accessibilityLabel).toMatch(/^Grave\. P0301/);
    expect(getByTestId('health-dtc-glossary-toggle')).toBeTruthy(); // SPEC 0076: glossary in «Más info»
  });

  it('without faults shows the empty message', async () => {
    mockWithTransport.mockResolvedValue({ dtcs: [], freezeFrame: null, errors: [] });
    const { getByTestId } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-none')).toBeTruthy());
  });
});

describe('HealthScreen — pre-ITV (SPEC 0047)', () => {
  it('is not shown while FEATURES.preItv is disabled', () => {
    const { queryByTestId } = render(<HealthScreen {...AVERIAS} />);
    expect(queryByTestId('health-preitv-action')).toBeNull();
  });
});

describe('HealthScreen — segunda mano (SPEC 0048)', () => {
  it('shows checks with label and the VIN', async () => {
    mockWithTransport.mockResolvedValue({
      verdict: 'red',
      vin: 'WVWZZZ1KZAM700000',
      checks: [{ id: 'recentClear', label: 'Borrado reciente de averías', traffic: 'red', message: 'Averías borradas hace solo 50 km.' }]
    });
    const { getByTestId, getByText } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-usedcar-action'));
    await waitFor(() => expect(getByTestId('health-usedcar-recentClear')).toBeTruthy());
    expect(getByText(/WVWZZZ1KZAM700000/)).toBeTruthy();
    expect(getByText('Problema detectado')).toBeTruthy();
  });
});

describe('HealthScreen — chequeo de salud (SPEC 0049)', () => {
  it('samples through the mutex and shows the result', async () => {
    jest.useFakeTimers();
    mockWithTransport.mockImplementation(async (fn: (s: unknown) => Promise<unknown>) =>
      fn({ connector: { sendAll: async (r: Buffer) => [Buffer.from([0x41, r[1], 0x80, 0x00])] } })
    );
    const { getByTestId } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-check-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(61_000);
    });
    jest.useRealTimers();
    await waitFor(() => expect(getByTestId('health-check-verdict')).toBeTruthy());
    expect(mockWithTransport.mock.calls.length).toBeGreaterThanOrEqual(60);
  });

  it('when unmounted midway it stops sampling', async () => {
    jest.useFakeTimers();
    mockWithTransport.mockImplementation(async (fn: (s: unknown) => Promise<unknown>) =>
      fn({ connector: { sendAll: async (r: Buffer) => [Buffer.from([0x41, r[1], 0x80, 0x00])] } })
    );
    const { getByTestId, unmount } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-check-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5_000);
    });
    unmount();
    const callsAtUnmount = mockWithTransport.mock.calls.length;
    expect(callsAtUnmount).toBeGreaterThan(1);
    await jest.advanceTimersByTimeAsync(60_000);
    jest.useRealTimers();
    expect(mockWithTransport.mock.calls.length).toBeLessThanOrEqual(callsAtUnmount + 1);
  });
});

describe('HealthScreen — guided check (Audit U5)', () => {
  let engineOn = false;
  const ecu = async (fn: (s: unknown) => Promise<unknown>) =>
    fn({
      connector: {
        sendAll: async (r: Buffer) => [Buffer.from(r[1] === 0x0c ? [0x41, 0x0c, engineOn ? 0x0c : 0x00, 0x00] : [0x41, r[1], 0x80, 0x00])]
      }
    });
  beforeEach(() => {
    engineOn = false;
    mockActivate.mockClear();
    mockDeactivate.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('steps ignition -> START NOW -> idle, with countdown and screen on', async () => {
    jest.useFakeTimers();
    mockWithTransport.mockImplementation(ecu);
    const { getByTestId } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-check-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    expect(mockActivate).toHaveBeenCalledWith('health-check');
    expect(getByTestId('health-check-step-title').props.children).toMatch(/Paso 1 de 3/);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(getByTestId('health-check-step-title').props.children).toMatch(/ARRANCA AHORA/);
    engineOn = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    expect(getByTestId('health-check-step-title').props.children).toMatch(/Paso 3 de 3/);
    expect(getByTestId('health-check-countdown').props.children.join('')).toMatch(/^\d+ s$/);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(getByTestId('health-check-verdict')).toBeTruthy();
    expect(mockDeactivate).toHaveBeenCalledWith('health-check');
  });

  it('Cancel stops sampling and gives no result', async () => {
    jest.useFakeTimers();
    mockWithTransport.mockImplementation(ecu);
    const { getByTestId, queryByTestId } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-check-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    fireEvent.press(getByTestId('health-check-cancel'));
    const calls = mockWithTransport.mock.calls.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(70_000);
    });
    expect(mockWithTransport.mock.calls.length).toBeLessThanOrEqual(calls + 1);
    expect(queryByTestId('health-check-verdict')).toBeNull();
    expect(getByTestId('health-check-notice').props.children).toMatch(/cancelado/);
    expect(mockDeactivate).toHaveBeenCalled();
  });

  it('if the connection is lost midway, aborts and explains', async () => {
    jest.useFakeTimers();
    mockWithTransport.mockImplementation(ecu);
    const { getByTestId, queryByTestId, rerender } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-check-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(3_000);
    });
    mockStatus = 'disconnected';
    rerender(<HealthScreen {...SALUD} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(70_000);
    });
    expect(queryByTestId('health-check-verdict')).toBeNull();
    expect(getByTestId('health-check-notice').props.children).toMatch(/perdido la conexión/);
  });
});

describe('HealthScreen — driving mode (Audit P1-17)', () => {
  it('while driving warns, blocks new reads and hides the text field', () => {
    act(() => useDrivingStore.getState().updateSpeed(60));
    const { getByTestId, queryByTestId } = render(<HealthScreen {...SALUD} />);
    expect(getByTestId('health-driving')).toBeTruthy();
    fireEvent.press(getByTestId('health-check-action'));
    fireEvent.press(getByTestId('health-segment-faults'));
    fireEvent.press(getByTestId('health-dtc-action'));
    expect(mockWithTransport).not.toHaveBeenCalled();
    fireEvent.press(getByTestId('health-segment-health'));
    expect(queryByTestId('health-trip-price')).toBeNull();
  });

  it('SPEC 0060: with co-pilot mode on while driving everything is enabled again', () => {
    act(() => useDrivingStore.getState().updateSpeed(60));
    const { getByTestId, queryByTestId } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-copilot'));
    expect(queryByTestId('health-driving')).toBeNull();
    expect(getByTestId('health-trip-price')).toBeTruthy();
    expect(getByTestId('health-check-action').props.accessibilityState).toMatchObject({ disabled: false });
    expect(getByTestId('health-usedcar-action').props.accessibilityState).toMatchObject({ disabled: false });
    fireEvent.press(getByTestId('health-segment-faults'));
    expect(getByTestId('health-dtc-action').props.accessibilityState).toMatchObject({ disabled: false });
  });
});

describe('HealthScreen — trayecto (SPEC 0051)', () => {
  it('detects the route, shows consumption and cost and stops on Parar', async () => {
    jest.useFakeTimers();
    // ECU without PID 10 but with 0B/0C/0F -> speed-density
    const responses: Record<string, number[]> = {
      '0100': [0x41, 0x00, 0x00, 0x3e, 0x00, 0x00], // 0B..0F soportados (bits 11-15)
      '010d': [0x41, 0x0d, 60],
      '010c': [0x41, 0x0c, 0x1f, 0x40],
      '010b': [0x41, 0x0b, 50],
      '010f': [0x41, 0x0f, 65]
    };
    mockWithTransport.mockImplementation(async (fn: (s: unknown) => Promise<unknown>) =>
      fn({ connector: { sendAll: async (r: Buffer) => [Buffer.from(responses[r.toString('hex')] ?? [0x7f, 0x01, 0x12])] } })
    );
    const { getByTestId, getByText } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-trip-action'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(getByText(/speed-density/)).toBeTruthy();
    expect(getByTestId('health-trip-instant')).toBeTruthy();
    expect(getByTestId('health-trip-totals')).toBeTruthy();
    fireEvent.press(getByTestId('health-trip-action'));
    const calls = mockWithTransport.mock.calls.length;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    jest.useRealTimers();
    expect(mockWithTransport.mock.calls.length).toBeLessThanOrEqual(calls + 1);
  });
});

describe('HealthScreen — deriva (SPEC 0052)', () => {
  it('analyzes the saved series without needing a connection', async () => {
    mockStatus = 'disconnected';
    mockLoadSeries.mockResolvedValueOnce({ restVoltage: [12.6, 12.6, 12.61, 12.59, 12.6, 12.6, 11.9] } as never);
    const { getByTestId, getByText } = render(<HealthScreen {...SALUD} />);
    fireEvent.press(getByTestId('health-drift-action'));
    await waitFor(() => expect(getByTestId('health-drift-restVoltage')).toBeTruthy());
    expect(getByText(/a la baja/)).toBeTruthy();
    expect(getByTestId('health-drift-fuelTrim')).toBeTruthy();
  });
});

describe('HealthScreen — informe (SPEC 0053)', () => {
  it('a section result reaches the exported report', async () => {
    mockWithTransport.mockResolvedValue({ dtcs: [], freezeFrame: null, errors: [] });
    const { getByTestId } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-none')).toBeTruthy());
    fireEvent.press(getByTestId('health-segment-health'));
    fireEvent.press(getByTestId('health-report-action'));
    await waitFor(() => expect(mockExportReport).toHaveBeenCalled());
    expect((mockExportReport.mock.calls[0][0] as { dtc: unknown }).dtc).toEqual({ dtcs: [], freezeFrame: null, errors: [], units: [], monitors: null });
  });
});

describe('HealthScreen — fault memory per unit and self-test results (SPEC 0063)', () => {
  it('groups by unit, «Sin averías» and «no ofrece» per unit, mode 06 rows only when answered', async () => {
    mockWithTransport.mockResolvedValue({ dtcs: [], freezeFrame: null, errors: [] });
    mockReadUnitDtcs.mockResolvedValue([
      { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [] },
      { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] },
      { ecu: '714', unitName: 'Cuadro de instrumentos', outcome: 'ok', dtcs: [{ code: 'B1234-1B', saeCode: 'B1234', statusByte: 0x09, extendedHex: '590601' }] },
      { ecu: '746', unitName: 'Climatización', outcome: 'not_offered', dtcs: [], message: 'La centralita no ofrece su memoria de averías' }
    ]);
    mockReadMonitors.mockResolvedValue([{ mid: 0xa3, tid: 0x0b, uasId: 0x24, value: 12, min: 0, max: 10, unit: '', scaled: true, pass: false }]);
    const { getByTestId } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-unit-714')).toBeTruthy());
    fireEvent.press(getByTestId('health-dtc-faultless-toggle'));
    fireEvent.press(getByTestId('health-dtc-unread-toggle'));
    expect(getByTestId('health-dtc-unit-710-note').props.children).toBe('Pasarela: Sin averías');
    expect(getByTestId('health-dtc-unit-746-note').props.children).toBe('Climatización: La centralita no ofrece su memoria de averías');
    fireEvent.press(getByTestId('health-monitors-toggle'));
    expect(getByTestId('health-dtc-714-B1234').props.accessibilityLabel).toMatch(/B1234-1B · confirmada/);
    expect(getByTestId('health-monitor-163:11').props.accessibilityLabel).toMatch(/Fallos de encendido cilindro 2 · prueba 0B · fallida/);
  });

  it('no self-test section when mode 06 is not offered', async () => {
    mockWithTransport.mockResolvedValue({ dtcs: [], freezeFrame: null, errors: [] });
    const { getByTestId, queryByTestId } = render(<HealthScreen {...AVERIAS} />);
    fireEvent.press(getByTestId('health-dtc-action'));
    await waitFor(() => expect(getByTestId('health-dtc-faultless-toggle')).toBeTruthy());
    expect(queryByTestId('health-monitors-toggle')).toBeNull();
  });
});

describe('HealthScreen — «Coche» segments (SPEC 0072)', () => {
  it('SPEC 0075 AC1: four segments in order, Resumen by default, unknown param → Resumen', () => {
    const def = render(<HealthScreen />);
    expect(['summary', 'faults', 'health', 'units'].map((k) => def.getByTestId(`health-segment-${k}`).props.accessibilityState.selected)).toEqual([true, false, false, false]);
    expect(def.getByTestId('car-summary')).toBeTruthy();
    expect(def.queryByTestId('health-dtc')).toBeNull();
    def.unmount();
    const unknown = render(<HealthScreen route={{ key: 'h', name: 'Health', params: { segment: 'nope' } } as never} />);
    expect(unknown.getByTestId('car-summary')).toBeTruthy();
    unknown.unmount();
    const units = render(<HealthScreen route={{ key: 'h', name: 'Health', params: { segment: 'units' } } as never} />);
    expect(units.getByTestId('car-units')).toBeTruthy();
    expect(units.queryByTestId('car-summary')).toBeNull();
  });

  it('SPEC 0075: Resumen links select a segment in place', () => {
    const setParams = jest.fn();
    const { getByTestId } = render(<HealthScreen navigation={{ setParams } as never} route={{ key: 'h', name: 'Health' } as never} />);
    fireEvent.press(getByTestId('car-summary-units'));
    expect(setParams).toHaveBeenLastCalledWith({ segment: 'units' });
    expect(getByTestId('car-units')).toBeTruthy();
  });

  it('AC3: with segment faults only «Averías» is mounted; with segment health only «Salud»', () => {
    const first = render(<HealthScreen {...AVERIAS} />);
    expect(first.getByTestId('health-dtc')).toBeTruthy();
    expect(first.queryByTestId('health-check')).toBeNull();
    expect(first.getByTestId('health-segment-faults').props.accessibilityState.selected).toBe(true);
    first.unmount();
    const second = render(<HealthScreen {...SALUD} />);
    expect(second.queryByTestId('health-dtc')).toBeNull();
    expect(second.getByTestId('health-check')).toBeTruthy();
  });

  it('AC3: pressing a segment writes it to the route params and swaps the body', () => {
    const setParams = jest.fn();
    const { getByTestId, queryByTestId } = render(
      <HealthScreen navigation={{ setParams } as never} route={{ key: 'h', name: 'Health' } as never} />
    );
    fireEvent.press(getByTestId('health-segment-health'));
    expect(setParams).toHaveBeenCalledWith({ segment: 'health' });
    expect(queryByTestId('health-dtc')).toBeNull();
    expect(getByTestId('health-check')).toBeTruthy();
  });

  it('the co-pilot toggle and the driving notice sit once above the segments', () => {
    act(() => useDrivingStore.getState().updateSpeed(60));
    const { getAllByTestId } = render(<HealthScreen {...SALUD} />);
    expect(getAllByTestId('health-driving')).toHaveLength(1);
    expect(getAllByTestId('health-copilot')).toHaveLength(1);
  });

  it('no «Ver todos los sensores» entry: Datos is a tab now', () => {
    const { queryByTestId } = render(<HealthScreen {...SALUD} />);
    expect(queryByTestId('health-open-explorer')).toBeNull();
  });
});
