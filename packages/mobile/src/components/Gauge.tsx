import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { G, Line, Circle, Path, Text as SvgText } from 'react-native-svg';
import { colors, fonts, typography } from '@/theme/tokens';
import type { GaugeThreshold } from '@/lib/sensor_display_catalog';
import { arcPath, gaugeZones, polar, zoneAt } from '@/lib/gauge_geometry';
import { formatTick, formatValue } from '@/lib/chart_scale';

export interface GaugeProps {
  /** Current reading. `null` (or NaN) = no data. Out of range: the needle is clamped, the text is not. */
  value: number | null;
  /** Lower bound of the gauge arc. */
  min: number;
  /** Upper bound of the gauge arc. */
  max: number;
  /** Unit label shown under the value (e.g. 'bar'). */
  unit: string;
  /** Catalog thresholds: warning/danger zones on the arc and the value color. */
  thresholds?: readonly GaugeThreshold[] | null;
  /** Width in px (height is proportional). Defaults to 220. */
  size?: number;
}

export const GAUGE_GEOMETRY = { cx: 100, cy: 100, needleLength: 70, arcDeg: 270, startDeg: -135 } as const;
/** viewBox: full needle sweep, zone ring and min/max labels (SPEC 0039, step 8). */
export const GAUGE_VIEWBOX = { minX: 0, minY: 4, width: 200, height: 176 } as const;

const CX = GAUGE_GEOMETRY.cx;
const CY = GAUGE_GEOMETRY.cy;
const NEEDLE_LENGTH = GAUGE_GEOMETRY.needleLength;
const START = GAUGE_GEOMETRY.startDeg;
const END = START + GAUGE_GEOMETRY.arcDeg;
const R_TRACK = 80;
const R_ZONE = 92;
const STATE_COLOR = { ok: colors.success, warn: colors.warn, danger: colors.danger } as const;

/** Value -> needle angle (degrees). Clamps to [min,max]; min===max -> startDeg. min→-135, mid→0, max→+135. */
export function needleAngleDeg(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  const ratio = max === min ? 0 : (clamped - min) / (max - min);
  return GAUGE_GEOMETRY.startDeg + ratio * GAUGE_GEOMETRY.arcDeg;
}

/** Needle tip in viewBox coords for a value. Always inside GAUGE_VIEWBOX. */
export function needleTip(value: number, min: number, max: number): { x: number; y: number } {
  const { cx, cy, needleLength } = GAUGE_GEOMETRY;
  const rad = (needleAngleDeg(value, min, max) * Math.PI) / 180;
  return { x: cx + needleLength * Math.sin(rad), y: cy - needleLength * Math.cos(rad) };
}

/**
 * 270° gauge (UI step 8): rounded track, outer ring with the warning and
 * danger zones, value arc in its zone color, rounded needle, min/max labels and
 * a large value with its unit. The static part (track, zones, labels) is memoized.
 *
 * NO-DATA state (value null or NaN): the needle and the value arc are NOT drawn and no
 * number is invented — '—' is shown (project rule: never simulated data).
 */
export function Gauge({ value, min, max, unit, thresholds = null, size = 220 }: GaugeProps): React.JSX.Element {
  const hasData = value !== null && Number.isFinite(value);
  const validRange = Number.isFinite(min) && Number.isFinite(max) && max > min;
  const span = validRange ? max - min : 1;

  const zones = useMemo(() => (validRange ? gaugeZones(min, max, thresholds) : []), [min, max, thresholds, validRange]);
  const angleOf = (v: number) => needleAngleDeg(v, min, max);

  const dial = useMemo(() => {
    const lo = polar(CX, CY, R_TRACK, START);
    const hi = polar(CX, CY, R_TRACK, END);
    return (
      <>
        <Path d={arcPath(CX, CY, R_TRACK, START, END)} stroke={colors.border} strokeWidth={12} strokeLinecap="round" fill="none" />
        {zones
          .filter((z) => z.state !== 'ok')
          .map((z) => (
            <Path
              key={`${z.state}${z.from}`}
              d={arcPath(CX, CY, R_ZONE, angleOf(z.from), angleOf(z.to))}
              stroke={STATE_COLOR[z.state]}
              strokeWidth={4}
              strokeLinecap="round"
              fill="none"
            />
          ))}
        {validRange ? (
          <>
            <SvgText x={lo.x + 6} y={lo.y + 22} fill={colors.muted} fontSize={13} textAnchor="middle">
              {formatTick(min, span / 4)}
            </SvgText>
            <SvgText x={hi.x - 6} y={hi.y + 22} fill={colors.muted} fontSize={13} textAnchor="middle">
              {formatTick(max, span / 4)}
            </SvgText>
          </>
        ) : null}
      </>
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zones, min, max, validRange, span]);

  const state = hasData ? zoneAt(zones, value) : null;
  const valueColor = state && state !== 'ok' ? STATE_COLOR[state] : colors.accent;
  const angleDeg = hasData ? angleOf(value) : START;
  // Signed range (e.g. -100..100 % trim): the value arc starts at 0, not at the minimum.
  const origin = validRange && min < 0 && max > 0 ? angleOf(0) : START;
  const h = (size * GAUGE_VIEWBOX.height) / GAUGE_VIEWBOX.width;

  return (
    <View style={styles.container} testID="gauge">
      <Svg width={size} height={h} viewBox={`${GAUGE_VIEWBOX.minX} ${GAUGE_VIEWBOX.minY} ${GAUGE_VIEWBOX.width} ${GAUGE_VIEWBOX.height}`}>
        {dial}
        {hasData && validRange && Math.abs(angleDeg - origin) > 0.5 ? (
          <Path
            d={arcPath(CX, CY, R_TRACK, Math.min(origin, angleDeg), Math.max(origin, angleDeg))}
            stroke={valueColor}
            strokeWidth={12}
            strokeLinecap="round"
            fill="none"
          />
        ) : null}
        {origin !== START ? (
          <Line x1={polar(CX, CY, R_TRACK - 9, origin).x} y1={polar(CX, CY, R_TRACK - 9, origin).y} x2={polar(CX, CY, R_TRACK + 9, origin).x} y2={polar(CX, CY, R_TRACK + 9, origin).y} stroke={colors.muted} strokeWidth={2} />
        ) : null}
        {hasData && (
          <G rotation={angleDeg} origin={`${CX}, ${CY}`}>
            <Line x1={CX} y1={CY + 10} x2={CX} y2={CY - NEEDLE_LENGTH} stroke={colors.accent} strokeWidth={4} strokeLinecap="round" />
          </G>
        )}
        <Circle cx={CX} cy={CY} r={8} fill={colors.muted} />
        <Circle cx={CX} cy={CY} r={3} fill={colors.bg} />
      </Svg>
      <Text testID="gauge-value" style={[styles.value, hasData && state && state !== 'ok' ? { color: valueColor } : null, !hasData && styles.noData]}>
        {hasData ? formatValue(value, span) : '—'}
        {hasData ? <Text style={styles.unit}>{` ${unit}`}</Text> : null}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center'
  },
  value: {
    fontFamily: fonts.mono,
    fontSize: typography.value,
    marginTop: -6,
    color: colors.fg
  },
  unit: {
    fontFamily: fonts.mono,
    fontSize: typography.body,
    color: colors.muted
  },
  noData: {
    color: colors.muted
  }
});
