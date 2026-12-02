/**
 * TelemetryWidgetCard — estado SIN DATO por vizKind. Regresión del bug
 * reportado: el widget de "Presión Refrigerante HVAC" (gauge, min 5) mostraba
 * "5 bar" con el dispositivo desconectado (reading null), porque el gauge caía
 * a `meta.min`. Ahora cada viz muestra '—' sin inventar un número.
 */
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { TelemetryWidgetCard } from './TelemetryWidgetCard';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';

/** Meta real del sensor HVAC de presión (gauge, min 5, max 16) — el del bug. */
const hvacGaugeMeta = getDisplayMeta('DID:0093');
/** Meta real del compresor (boolean). */
const compressorMeta = getDisplayMeta('DID:0002');

describe('TelemetryWidgetCard — estado sin dato (reading null)', () => {
  it('el gauge HVAC sin lectura muestra "—", NO "5" ni "5 bar"', () => {
    if (!hvacGaugeMeta || hvacGaugeMeta.vizKind !== 'gauge') {
      throw new Error('fixture inválido: DID:0093 debe resolver a un gauge');
    }
    render(<TelemetryWidgetCard testID="w" meta={hvacGaugeMeta} reading={null} />);

    const value = screen.getByTestId('gauge-value');
    expect(value).toHaveTextContent('—');
    expect(value).not.toHaveTextContent('5');
  });

  it('el gauge HVAC con lectura real sí muestra el número', () => {
    if (!hvacGaugeMeta) throw new Error('fixture inválido');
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

  it('el boolean del compresor sin lectura muestra "—", NO "OFF"', () => {
    if (!compressorMeta || compressorMeta.vizKind !== 'boolean') {
      throw new Error('fixture inválido: DID:0002 debe resolver a un boolean');
    }
    render(<TelemetryWidgetCard testID="w" meta={compressorMeta} reading={null} />);

    expect(screen.getByTestId('boolean-indicator-state').props.children).toBe('—');
  });
});

/**
 * SPEC 0035 (contract §5, §6) — `onOpen` (aditivo): la tarjeta envuelve el
 * cuerpo en un Pressable `${testID}-open` que abre el detalle (Dashboard)
 * SOLO cuando se pasa `onOpen`. Los casos previos (sin `onOpen`) no lo
 * ejercitan y siguen verdes sin cambios.
 */
describe('TelemetryWidgetCard — onOpen (SPEC 0035 RF4)', () => {
  it('pressing the card body calls onOpen once when provided', () => {
    if (!hvacGaugeMeta) throw new Error('fixture inválido: DID:0093 debe resolver a un gauge');
    const onOpen = jest.fn();
    render(<TelemetryWidgetCard testID="w" meta={hvacGaugeMeta} reading={null} onOpen={onOpen} />);

    fireEvent.press(screen.getByTestId('w-open'));

    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe('TelemetryWidgetCard — serie con tiempo (UI paso 8 restos)', () => {
  it('un corte de conexión en la serie del widget de línea se dibuja como hueco (dos tramos)', () => {
    const meta = getDisplayMeta('PID:05');
    if (!meta || meta.vizKind !== 'line') throw new Error('fixture inválido: PID:05 debe ser línea');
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
