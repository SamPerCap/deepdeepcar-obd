import React, { useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Path, Line, Circle, Defs, LinearGradient, Stop, Text as SvgText, Rect } from 'react-native-svg';
import { colors, fonts, typography } from '@/theme/tokens';
import { finiteExtent, formatClock, formatTick, formatValue, nextDomain, niceTicks, type Domain } from '@/lib/chart_scale';
import { areaPath, downsampleMinMax, gapThreshold, nearestIndex, smoothPath, toSegments } from '@/lib/chart_path';
import type { GaugeThreshold } from '@/lib/sensor_display_catalog';

import type { TimedPoint } from '@/lib/sensor_status';

/** Punto con tiempo (ms). Para series de una grabacion o de widgets en vivo. */
export type { TimedPoint };

export interface LineChartProps {
  /** Serie sin tiempo (buffer de ventana fija), la mas antigua primero. */
  points?: readonly number[];
  /** Serie con tiempo; si se da, tiene prioridad sobre `points` y activa el eje de tiempo y los huecos. */
  series?: readonly TimedPoint[];
  /** Ancho en px; sin el, la grafica ocupa el ancho del contenedor. */
  width?: number;
  /** Alto en px (por defecto 120). */
  height?: number;
  /** Limites fisicos del sensor: el eje no los rebasa y los valores fuera se recortan. */
  min?: number | null;
  max?: number | null;
  /** Unidad, junto a las marcas y en el tooltip. */
  unit?: string;
  /** Umbrales de aviso/peligro (lineas discontinuas con el color de estado). */
  thresholds?: readonly GaugeThreshold[] | null;
  /** Eje X fijo en ms (p. ej. [0, duracion] en el replay); sin el, se ajusta a la serie. */
  xDomain?: readonly [number, number];
  /** Posicion de reproduccion (ms): lo anterior va en acento, lo posterior atenuado. */
  playhead?: number;
  /** Tocar muestra un cursor con el valor y la hora. */
  interactive?: boolean;
  /** Fila de minimo y maximo de la ventana bajo la grafica. */
  showStats?: boolean;
}

const PAD = { top: 8, right: 8, bottom: 4 };
const AXIS_W = 44;
const TIME_AXIS_H = 20;
const LABEL_SIZE = 12;
const STATE_COLOR = { ok: colors.success, warn: colors.warn, danger: colors.danger } as const;

interface Prepared {
  ts: number[];
  vs: number[];
  timed: boolean;
}

function prepare(points: readonly number[] | undefined, series: readonly TimedPoint[] | undefined, maxPts: number): Prepared {
  if (series) {
    const reduced = downsampleMinMax(
      series.map((p) => ({ t: p.tMs, v: p.value })),
      Math.max(8, Math.floor(maxPts / 2))
    );
    return { ts: reduced.map((p) => p.t), vs: reduced.map((p) => p.v), timed: true };
  }
  const vs = (points ?? []).slice();
  return { ts: vs.map((_, i) => i), vs, timed: false };
}

/**
 * Grafica de linea (UI paso 8): eje Y con marcas redondas y unidad, rejilla sutil, curva
 * monotona sin overshoot con relleno degradado, huecos como huecos, umbrales con colores de
 * estado, dominio con histeresis (no salta en cada lectura) y cursor opcional al tocar.
 * Memoizada: a 1-5 Hz solo se recalculan las rutas; rejilla y ejes se reutilizan mientras el
 * dominio no cambie.
 */
function LineChartImpl({
  points,
  series,
  width,
  height = 120,
  min = null,
  max = null,
  unit = '',
  thresholds = null,
  xDomain,
  playhead,
  interactive = false,
  showStats = false
}: LineChartProps): React.JSX.Element {
  const [measured, setMeasured] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);
  const w = width ?? (measured > 0 ? measured : 300);
  const showAxis = height >= 70;

  const data = useMemo(() => prepare(points, series, w), [points, series, w]);
  const xLo = xDomain ? xDomain[0] : data.ts[0] ?? 0;
  const xHi = xDomain ? xDomain[1] : data.ts[data.ts.length - 1] ?? 1;

  // Dominio Y con histeresis: se guarda entre renders y solo cambia cuando hace falta.
  const domainRef = useRef<Domain | null>(null);
  const extent = useMemo(() => finiteExtent(data.vs), [data]);
  const tickCount = Math.max(2, Math.min(5, Math.floor((height - PAD.top) / 32)));
  const domain = nextDomain(domainRef.current, extent, { hardMin: min, hardMax: max, ticks: tickCount });
  domainRef.current = domain;

  const timeAxis = showAxis && data.timed;
  const plot = {
    x0: showAxis ? AXIS_W : 0,
    x1: w - (showAxis ? PAD.right : 0),
    y0: PAD.top,
    y1: height - (timeAxis ? TIME_AXIS_H : PAD.bottom)
  };

  const sx = (t: number) => plot.x0 + (xHi === xLo ? 0.5 : (t - xLo) / (xHi - xLo)) * (plot.x1 - plot.x0);
  const sy = (v: number) => {
    if (!domain) return plot.y1;
    const c = Math.min(domain.max, Math.max(domain.min, v));
    return plot.y1 - ((c - domain.min) / (domain.max - domain.min)) * (plot.y1 - plot.y0);
  };

  // Rejilla, marcas y umbrales: dependen solo del dominio y del tamano.
  const grid = useMemo(() => {
    if (!domain || !showAxis) return null;
    const ticks = niceTicks(domain.min, domain.max, tickCount);
    const step = ticks.length > 1 ? ticks[1] - ticks[0] : 1;
    const els: React.ReactNode[] = ticks.map((t) => {
      const y = sy(t);
      return (
        <React.Fragment key={`y${t}`}>
          <Line x1={plot.x0} x2={plot.x1} y1={y} y2={y} stroke={colors.border} strokeWidth={1} />
          <SvgText x={plot.x0 - 6} y={y + 4} fill={colors.muted} fontSize={LABEL_SIZE} textAnchor="end">
            {formatTick(t, step, { compact: true })}
          </SvgText>
        </React.Fragment>
      );
    });
    for (const th of thresholds ?? []) {
      if (th.limit === undefined || th.state === 'ok' || th.limit <= domain.min || th.limit >= domain.max) continue;
      const y = sy(th.limit);
      els.push(<Line key={`th${th.limit}`} x1={plot.x0} x2={plot.x1} y1={y} y2={y} stroke={STATE_COLOR[th.state]} strokeWidth={1} strokeDasharray="4 4" />);
    }
    if (timeAxis) {
      const span = xHi - xLo;
      const xt = niceTicks(0, span / 1000, Math.max(2, Math.floor((plot.x1 - plot.x0) / 70)));
      xt.forEach((s) =>
        els.push(
          <SvgText key={`x${s}`} x={sx(xLo + s * 1000)} y={height - 4} fill={colors.muted} fontSize={LABEL_SIZE} textAnchor="middle">
            {formatClock(s * 1000)}
          </SvgText>
        )
      );
    }
    return els;
    // sx/sy dependen de lo listado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [domain, w, height, showAxis, timeAxis, xLo, xHi, thresholds, tickCount]);

  // Rutas: se recalculan con los datos.
  const paths = useMemo(() => {
    if (!domain) return null;
    const maxGap = data.timed ? gapThreshold(data.ts) : Infinity;
    const pts = data.ts.map((t, i) => ({ x: sx(t), y: Number.isFinite(data.vs[i]) ? sy(data.vs[i]) : null }));
    // Suelo del 4 % del ancho: lecturas algo mas espaciadas que la mediana no se pintan sueltas.
    const gapPx = data.timed && Number.isFinite(maxGap)
      ? Math.max((plot.x1 - plot.x0) * 0.04, (maxGap / Math.max(1, xHi - xLo)) * (plot.x1 - plot.x0))
      : Infinity;
    const split = playhead === undefined ? -1 : data.ts.findIndex((t) => t > playhead);
    const played = split < 0 ? pts : pts.slice(0, split);
    const rest = split < 0 ? [] : pts.slice(Math.max(0, split - 1));
    const playedSegs = toSegments(played, gapPx);
    return {
      line: playedSegs.map((s) => smoothPath(s)).join(''),
      area: playedSegs.map((s) => areaPath(s, plot.y1)).join(''),
      dots: playedSegs.filter((s) => s.length === 1).map((s) => s[0]),
      rest: toSegments(rest, gapPx)
        .map((s) => smoothPath(s))
        .join('')
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, domain, w, height, xLo, xHi, playhead, showAxis]);

  const onTouch = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX;
    const xs = data.ts.map(sx);
    const i = nearestIndex(xs, x);
    setCursor(i >= 0 && Number.isFinite(data.vs[i]) ? i : null);
  };

  const empty = !domain;
  const cur = cursor !== null && cursor < data.vs.length ? cursor : null;
  const span = domain ? domain.max - domain.min : 1;

  return (
    <View
      style={width === undefined ? styles.fill : undefined}
      onLayout={width === undefined ? (e: LayoutChangeEvent) => setMeasured(Math.round(e.nativeEvent.layout.width)) : undefined}
    >
      <View
        onStartShouldSetResponder={() => interactive && !empty}
        onResponderGrant={onTouch}
        onResponderMove={onTouch}
        testID="line-chart-touch"
      >
        <Svg width={w} height={height} testID="line-chart">
          <Defs>
            <LinearGradient id="lcFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={colors.accent} stopOpacity={0.28} />
              <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          {grid}
          {empty ? (
            <SvgText x={w / 2} y={height / 2 + 5} fill={colors.muted} fontSize={typography.caption} textAnchor="middle">
              Esperando datos
            </SvgText>
          ) : null}
          {paths?.area ? <Path d={paths.area} fill="url(#lcFill)" /> : null}
          {paths?.rest ? <Path d={paths.rest} fill="none" stroke={colors.borderStrong} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null}
          {paths?.line ? <Path d={paths.line} fill="none" stroke={colors.accent} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" /> : null}
          {paths?.dots.map((p, i) => <Circle key={`d${i}`} cx={p.x} cy={p.y} r={3.5} fill={colors.accent} />)}
          {playhead !== undefined && !empty ? (
            <Line x1={sx(playhead)} x2={sx(playhead)} y1={plot.y0} y2={plot.y1} stroke={colors.accentLine} strokeWidth={1} />
          ) : null}
          {cur !== null ? (
            <Cursor
              x={sx(data.ts[cur])}
              y={sy(data.vs[cur])}
              plot={plot}
              label={`${formatValue(data.vs[cur], span)} ${unit}`.trim() + (data.timed ? ` · ${formatClock(data.ts[cur] - xLo)}` : '')}
            />
          ) : null}
        </Svg>
      </View>
      {showStats && extent ? (
        <Text testID="line-chart-stats" style={styles.stats}>
          mín {formatValue(extent.min, span)} · máx {formatValue(extent.max, span)} {unit}
        </Text>
      ) : null}
    </View>
  );
}

function Cursor({ x, y, plot, label }: { x: number; y: number; plot: { x0: number; x1: number; y0: number; y1: number }; label: string }): React.JSX.Element {
  const boxW = Math.max(60, label.length * 7.5 + 12);
  const bx = Math.min(plot.x1 - boxW, Math.max(plot.x0, x - boxW / 2));
  // La caja va en la mitad contraria al punto para no taparlo.
  const by = y < (plot.y0 + plot.y1) / 2 ? plot.y1 - 24 : plot.y0;
  return (
    <>
      <Line x1={x} x2={x} y1={plot.y0} y2={plot.y1} stroke={colors.fg} strokeWidth={1} strokeOpacity={0.5} />
      <Circle cx={x} cy={y} r={5} fill={colors.bg} stroke={colors.accent} strokeWidth={2.5} />
      <Rect x={bx} y={by} width={boxW} height={22} rx={6} fill={colors.surface2} stroke={colors.borderStrong} />
      <SvgText testID="line-chart-cursor" x={bx + boxW / 2} y={by + 15} fill={colors.fg} fontSize={LABEL_SIZE} textAnchor="middle">
        {label}
      </SvgText>
    </>
  );
}

export const LineChart = React.memo(LineChartImpl);

const styles = StyleSheet.create({
  fill: { alignSelf: 'stretch' },
  stats: { color: colors.muted, fontFamily: fonts.mono, fontSize: typography.caption, marginTop: 4 }
});
