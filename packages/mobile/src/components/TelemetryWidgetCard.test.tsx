/**
 * TelemetryWidgetCard — NO-DATA state per vizKind. Regression for the reported
 * bug: the "Presión Refrigerante HVAC" widget (gauge, min 5) showed
 * "5 bar" with the device disconnected (reading null), because the gauge fell back
 * to `meta.min`. Now each viz shows '—' without inventing a number.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { TelemetryWidgetCard } from './TelemetryWidgetCard';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { usePedalCalibration } from '@/store/pedal_calibration_store';

const mockSavePedal = jest.fn(async () => undefined);
jest.mock('@/services/pedal_calibration_repository', () => ({
  loadPedalCalibrations: jest.fn(async () => ({})),
  savePedalCalibrations: (...a: unknown[]) => mockSavePedal(...(a as []))
}));

/** Real meta of the HVAC pressure sensor (gauge, min 5, max 16) — the one from the bug. */
const hvacGaugeMeta = getDisplayMeta('DID:0093');
/** Real meta of the compressor (boolean). */
const compressorMeta = getDisplayMeta('DID:0002');

describe('TelemetryWidgetCard — no-data state (reading null)', () => {
  it('the HVAC gauge without a reading shows "—", NOT "5" or "5 bar"', () => {
    if (!hvacGaugeMeta || hvacGaugeMeta.vizKind !== 'gauge') {
      throw new Error('invalid fixture: DID:0093 must resolve to a gauge');
    }
    render(<TelemetryWidgetCard testID="w" meta={hvacGaugeMeta} reading={null} />);

    const value = screen.getByTestId('gauge-value');
    expect(value).toHaveTextContent('—');
    expect(value).not.toHaveTextContent('5');
  });

  it('the HVAC gauge with a real reading does show the number', () => {
    if (!hvacGaugeMeta) throw new Error('invalid fixture');
    const reading: SensorReadingResponseDTO = {
      did: 'DID:0093',
      value: 9,
      unit: 'bar',
      withinRange: true,
      range: [5, 16]
    };
    render(<TelemetryWidgetCard testID="w" meta={hvacGaugeMeta} reading={reading} />);

    expect(screen.getByTestId('gauge-value')).toHaveTextContent('9 bar');
  });

  it('the compressor boolean without a reading shows "—", NOT "OFF"', () => {
    if (!compressorMeta || compressorMeta.vizKind !== 'boolean') {
      throw new Error('invalid fixture: DID:0002 must resolve to a boolean');
    }
    render(<TelemetryWidgetCard testID="w" meta={compressorMeta} reading={null} />);

    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('—');
  });
});

/**
 * SPEC 0035 (contract §5, §6) — `onOpen` (additive): the card wraps the
 * body in a `${testID}-open` Pressable that opens the detail (Dashboard)
 * ONLY when `onOpen` is passed. The previous cases (without `onOpen`) do not
 * exercise it and stay green unchanged.
 */
describe('TelemetryWidgetCard — onOpen (SPEC 0035 RF4)', () => {
  it('pressing the card body calls onOpen once when provided', () => {
    if (!hvacGaugeMeta) throw new Error('invalid fixture: DID:0093 must resolve to a gauge');
    const onOpen = jest.fn();
    render(<TelemetryWidgetCard testID="w" meta={hvacGaugeMeta} reading={null} onOpen={onOpen} />);

    fireEvent.press(screen.getByTestId('w-open'));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('TelemetryWidgetCard — timed series (UI step 8 leftovers)', () => {
  it('a connection drop in the line widget series is drawn as a gap (two segments)', () => {
    const meta = getDisplayMeta('PID:05');
    if (!meta || meta.vizKind !== 'line') throw new Error('invalid fixture: PID:05 must be a line');
    const series = [0, 500, 1000, 1500, 60_000, 60_500, 61_000].map((tMs, i) => ({ tMs, value: 85 + i }));
    const reading: SensorReadingResponseDTO = { did: 'PID:05', value: 91, unit: '°C', withinRange: true, range: [-40, 215] };
    const { toJSON } = render(<TelemetryWidgetCard testID="w" meta={meta} reading={reading} history={series} />);
    const paths: string[] = [];
    const walk = (n: unknown): void => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      const node = n as { props?: { d?: unknown }; children?: unknown };
      if (typeof node.props?.d === 'string') paths.push(node.props.d);
      walk(node.children);
    };
    walk(toJSON());
    const line = paths.find((d) => !d.endsWith('Z'));
    expect(line?.match(/M/g)).toHaveLength(2);
  });
});

describe('TelemetryWidgetCard — pedal travel (SPEC 0059 RF3, AC6)', () => {
  const pedal = (value: number): SensorReadingResponseDTO => ({ did: 'PID:49', value, unit: '%', withinRange: true, range: [0, 100] });

  beforeEach(() => {
    mockSavePedal.mockClear();
    // OBDb 2023 Ibiza PID 49 extremes, already learned and stored.
    usePedalCalibration.setState({
      vehicleId: 'seat-ibiza-6f',
      hydrated: true,
      calibrations: { 'PID:49': { minSeen: 14.1, maxSeen: 72.9 } }
    });
  });

  it('shows «Pisado: N %» under the pedal value, rescaled with the learned calibration', () => {
    const meta = getDisplayMeta('PID:49');
    if (!meta) throw new Error('PID:49 must be in the catalog');
    expect(meta.name).toBe('Posición del pedal del acelerador');
    render(<TelemetryWidgetCard testID="w" meta={meta} reading={pedal(43.5)} />);
    expect(screen.getByTestId('w-pedal')).toHaveTextContent('Pisado: 50 %');
  });

  it('foot off reads 0 % and a new maximum widens and persists the calibration', () => {
    const meta = getDisplayMeta('PID:49');
    if (!meta) throw new Error('fixture');
    const { rerender } = render(<TelemetryWidgetCard testID="w" meta={meta} reading={pedal(14.1)} />);
    expect(screen.getByTestId('w-pedal')).toHaveTextContent('Pisado: 0 %');
    expect(mockSavePedal).not.toHaveBeenCalled();
    rerender(<TelemetryWidgetCard testID="w" meta={meta} reading={pedal(80)} />);
    expect(screen.getByTestId('w-pedal')).toHaveTextContent('Pisado: 100 %');
    expect(mockSavePedal).toHaveBeenCalledWith('seat-ibiza-6f', { 'PID:49': { minSeen: 14.1, maxSeen: 80 } });
  });

  it('no line without a reading, nor for the throttle plate (renamed, same pin key)', () => {
    const pedalMeta = getDisplayMeta('PID:49');
    const throttle = getDisplayMeta('PID:11');
    if (!pedalMeta || !throttle) throw new Error('fixture');
    render(<TelemetryWidgetCard testID="p" meta={pedalMeta} reading={null} />);
    expect(screen.queryByTestId('p-pedal')).toBeNull();
    expect(throttle.name).toBe('Apertura de la mariposa');
    render(<TelemetryWidgetCard testID="t" meta={throttle} reading={{ ...pedal(14), did: 'PID:11' }} />);
    expect(screen.getByText('Apertura de la mariposa')).toBeTruthy();
    expect(screen.queryByTestId('t-pedal')).toBeNull();
  });
});

describe('TelemetryWidgetCard — SPEC 0068 viz kinds', () => {
  const dto = (did: string, value: number, unit: string): SensorReadingResponseDTO => ({ did, value, unit, withinRange: true, range: [0, 255] });
  const meta = (ref: string) => {
    const m = getDisplayMeta(ref);
    if (!m) throw new Error(`invalid fixture ${ref}`);
    return m;
  };

  it('value: odometer as a grouped number, no chart or dial', () => {
    render(<TelemetryWidgetCard testID="w" meta={meta('DID:2203@714')} reading={dto('DID:2203@714', 48213, 'km')} />);
    expect(screen.getByTestId('widget-value')).toHaveTextContent('48.213 km');
    expect(screen.queryByTestId('gauge-value')).toBeNull();
    expect(screen.queryByTestId('widget-line-value')).toBeNull();
  });

  it('state: gear shows «N» / «3ª» / «—»', () => {
    const { rerender } = render(<TelemetryWidgetCard testID="w" meta={meta('DID:14CB')} reading={dto('DID:14CB', 0, 'marcha')} />);
    expect(screen.getByTestId('widget-state')).toHaveTextContent('N');
    rerender(<TelemetryWidgetCard testID="w" meta={meta('DID:14CB')} reading={dto('DID:14CB', 3, 'marcha')} />);
    expect(screen.getByTestId('widget-state')).toHaveTextContent('3ª');
    rerender(<TelemetryWidgetCard testID="w" meta={meta('DID:14CB')} reading={null} />);
    expect(screen.getByTestId('widget-state')).toHaveTextContent('—');
    expect(screen.queryByTestId('gauge-value')).toBeNull();
  });

  it('bits: PID 13 lists each sensor with Sí/No; PID 41 lists only the active ones', () => {
    const { rerender } = render(<TelemetryWidgetCard testID="w" meta={meta('PID:13')} reading={dto('PID:13', 0x03, 'flag')} />);
    expect(screen.getByTestId('widget-bit-0')).toHaveTextContent('Banco 1, sonda 1✓ Sí');
    expect(screen.getByTestId('widget-bit-4')).toHaveTextContent('Banco 2, sonda 1– No');
    expect(screen.queryByTestId('gauge-value')).toBeNull();
    rerender(<TelemetryWidgetCard testID="w" meta={meta('PID:41')} reading={dto('PID:41', 2 ** 16 + 2 ** 8, 'flag')} />);
    expect(screen.getByTestId('widget-bits-count')).toHaveTextContent('2 de 23 activos');
    expect(screen.getByTestId('widget-bit-16')).toBeTruthy();
    expect(screen.queryByTestId('widget-bit-0')).toBeNull();
  });

  it('gauge: speed dial ends at the display range (220), not at 255', () => {
    const s = JSON.stringify(render(<TelemetryWidgetCard testID="w" meta={meta('PID:0D')} reading={dto('PID:0D', 90, 'km/h')} />).toJSON());
    expect(s).toContain('"content":"220"');
    expect(s).not.toContain('"content":"255"');
  });
});
