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
