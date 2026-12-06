import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { ResolvedDisplayMeta } from '@/lib/sensor_display_catalog';
import { Gauge } from '@/components/Gauge';
import { LineChart } from '@/components/LineChart';
import { BooleanIndicator } from '@/components/BooleanIndicator';
import { SensorValueView, isTextualViz } from '@/components/SensorValueView';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';
import { formatValue } from '@/lib/chart_scale';
import type { TimedPoint } from '@/lib/sensor_status';
import { usePedalTravel } from '@/hooks/usePedalTravel';

export interface TelemetryWidgetCardProps {
  testID: string;
  meta: ResolvedDisplayMeta;
  reading: SensorReadingResponseDTO | null;
  history?: readonly TimedPoint[];
  onUnpin?: () => void;
  onOpen?: () => void;
}

const EMPTY: readonly TimedPoint[] = [];

interface WidgetBodyProps {
  meta: ResolvedDisplayMeta;
  reading: SensorReadingResponseDTO | null;
  history?: readonly TimedPoint[];
}

/**
 * Body per vizKind. No-data state (reading null): each viz shows '—', NOT
 * an invented value — before, the gauge fell back to `meta.min` and the boolean to 0, which
 * looked like real readings with the device disconnected.
 */
function WidgetBody({ meta, reading, history }: WidgetBodyProps): React.JSX.Element {
  // SPEC 0068: counters, enums and bit fields are text, never a dial or a chart.
  if (isTextualViz(meta.vizKind)) {
    return <SensorValueView testID="widget" spec={meta} value={reading ? reading.value : null} compact />;
  }
  if (meta.vizKind === 'gauge') {
    // SPEC 0068 RF4: the dial spans the physical display range, not the byte encoding limit.
    return (
      <Gauge
        value={reading ? reading.value : null}
        min={meta.displayMin ?? meta.min ?? 0}
        max={meta.gaugeMax ?? meta.displayMax ?? meta.max ?? 0}
        unit={meta.unit}
        thresholds={meta.thresholds}
      />
    );
  }
  if (meta.vizKind === 'line') {
    return (
      <>
        <Text testID="widget-line-value" style={styles.bigValue}>
          {reading ? formatValue(reading.value, (meta.displayMax ?? meta.max ?? 0) - (meta.displayMin ?? meta.min ?? 0)) : '—'}
          {reading ? <Text style={styles.unit}>{` ${meta.unit}`}</Text> : null}
        </Text>
        <LineChart series={history ?? EMPTY} min={meta.min} max={meta.max} unit={meta.unit} thresholds={meta.thresholds} showStats />
      </>
    );
  }
  return <BooleanIndicator value={reading ? reading.value : null} label={meta.name} />;
}

/** Telemetry widget card: header (name + unpin) + viz by type. */
export function TelemetryWidgetCard({
  testID,
  meta,
  reading,
  history,
  onUnpin,
  onOpen
}: TelemetryWidgetCardProps): React.JSX.Element {
  // SPEC 0059: pedal PIDs never read 0-100 %; the subtitle rescales them to how much it is pressed.
  const pedalText = usePedalTravel(meta.did, reading?.value);
  return (
    <View testID={testID} style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.name}>{meta.name}</Text>
        {onUnpin && (
          <PressableScale testID={`${testID}-unpin`} accessibilityRole="button" onPress={onUnpin}>
            <Text style={styles.unpin}>Anclado ✓</Text>
          </PressableScale>
        )}
      </View>
      {onOpen ? (
        <PressableScale testID={`${testID}-open`} accessibilityRole="button" onPress={onOpen}>
          <WidgetBody meta={meta} reading={reading} history={history} />
        </PressableScale>
      ) : (
        <WidgetBody meta={meta} reading={reading} history={history} />
      )}
      {pedalText !== null ? (
        <Text testID={`${testID}-pedal`} style={styles.subtitle}>
          {pedalText}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
    gap: spacing.sm
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  name: {
    color: colors.fg,
    fontFamily: fonts.display,
    fontSize: typography.caption,
    flexShrink: 1
  },
  subtitle: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
    textAlign: 'center'
  },
  unpin: {
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  },
  bigValue: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.value
  },
  unit: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.body
  }
});
