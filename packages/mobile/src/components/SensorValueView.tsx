import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';
import { bitRows, decodeBytes, groupThousands, rawBits, stateLabel, type FormatSpec } from '@/lib/sensor_value_format';

export interface SensorValueViewProps {
  testID: string;
  spec: FormatSpec;
  /** Decoded reading; null = no data ('—', never an invented value). */
  value: number | null;
  /** Widget card: a long bit table (PID 41 has 30 flags) lists only the active ones. */
  compact?: boolean;
}

/** Above this many flags the compact view lists only the active ones. */
export const COMPACT_BITS_MAX = 8;

/** Large number with Spanish grouping (odometers, counters, times). */
function ValueBody({ testID, spec, value }: SensorValueViewProps): React.JSX.Element {
  return (
    <Text testID={`${testID}-value`} style={styles.big}>
      {value === null ? '—' : groupThousands(value, spec.decimals)}
      {value !== null && spec.unit ? <Text style={styles.unit}>{` ${spec.unit}`}</Text> : null}
    </Text>
  );
}

/** Labelled enum: one word or short phrase («3ª», «Gasolina»). */
function StateBody({ testID, spec, value }: SensorValueViewProps): React.JSX.Element {
  return (
    <View style={styles.stateBox}>
      <Text testID={`${testID}-state`} style={styles.stateText}>
        {value === null ? '—' : stateLabel(spec, value)}
      </Text>
    </View>
  );
}

/** One row per flag with a word and a mark (never colour only); raw bits when there is no table. */
function BitsBody({ testID, spec, value, compact }: SensorValueViewProps): React.JSX.Element {
  if (value === null) {
    return (
      <Text testID={`${testID}-bits-empty`} style={styles.big}>
        —
      </Text>
    );
  }
  const rows = bitRows(spec, value);
  if (!rows) {
    return (
      <Text testID={`${testID}-bits-raw`} style={styles.raw}>
        {rawBits(value, decodeBytes(spec))}
      </Text>
    );
  }
  const shortened = compact === true && rows.length > COMPACT_BITS_MAX;
  const shown = shortened ? rows.filter((r) => r.on) : rows;
  return (
    <View testID={`${testID}-bits`} style={styles.bits}>
      {shortened ? (
        <Text testID={`${testID}-bits-count`} style={styles.bitState}>
          {shown.length} de {rows.length} activos
        </Text>
      ) : null}
      {shown.map((r) => (
        <View key={r.bit} testID={`${testID}-bit-${r.bit}`} style={styles.bitRow} accessible accessibilityLabel={`${r.label}: ${r.on ? 'sí' : 'no'}`}>
          <Text style={styles.bitLabel}>{r.label}</Text>
          <Text style={[styles.bitState, r.on && styles.bitOn]}>{r.on ? '✓ Sí' : '– No'}</Text>
        </View>
      ))}
    </View>
  );
}

/** SPEC 0068 RF2: body of the 'value', 'state' and 'bits' kinds (widget card and both detail views). */
export function SensorValueView(props: SensorValueViewProps): React.JSX.Element | null {
  switch (props.spec.vizKind) {
    case 'value':
      return <ValueBody {...props} />;
    case 'state':
      return <StateBody {...props} />;
    case 'bits':
      return <BitsBody {...props} />;
    default:
      return null;
  }
}

/** True for the kinds SensorValueView draws. */
export function isTextualViz(kind: FormatSpec['vizKind']): boolean {
  return kind === 'value' || kind === 'state' || kind === 'bits';
}

const styles = StyleSheet.create({
  big: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.value
  },
  unit: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.body
  },
  stateBox: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface2,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm
  },
  stateText: {
    color: colors.fg,
    fontFamily: fonts.display,
    fontSize: typography.value
  },
  raw: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.body
  },
  bits: {
    gap: spacing.xs
  },
  bitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md
  },
  bitLabel: {
    color: colors.fg,
    fontFamily: fonts.body,
    fontSize: typography.caption,
    flexShrink: 1
  },
  bitState: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  },
  bitOn: {
    color: colors.success
  }
});
