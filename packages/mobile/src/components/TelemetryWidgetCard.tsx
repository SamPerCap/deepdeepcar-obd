import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { ResolvedDisplayMeta } from '@/lib/sensor_display_catalog';
import { Gauge } from '@/components/Gauge';
import { LineChart } from '@/components/LineChart';
import { BooleanIndicator } from '@/components/BooleanIndicator';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';
import { formatValue } from '@/lib/chart_scale';
import type { TimedPoint } from '@/lib/sensor_status';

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
 * Cuerpo por vizKind. Estado no-data (reading null): cada viz muestra '—', NO
 * un valor inventado — antes el gauge caía a `meta.min` y el boolean a 0, que
 * se veían como lecturas reales con el dispositivo desconectado.
 */
function WidgetBody({ meta, reading, history }: WidgetBodyProps): React.JSX.Element {
  if (meta.vizKind === 'gauge') {
    return (
      <Gauge
        value={reading ? reading.value : null}
        min={meta.min ?? 0}
        max={meta.gaugeMax ?? meta.max ?? 0}
        unit={meta.unit}
        thresholds={meta.thresholds}
      />
    );
  }
  if (meta.vizKind === 'line') {
    return (
      <>
        <Text testID="widget-line-value" style={styles.bigValue}>
          {reading ? formatValue(reading.value, (meta.max ?? 0) - (meta.min ?? 0)) : '—'}
          {reading ? <Text style={styles.unit}>{` ${meta.unit}`}</Text> : null}
        </Text>
        <LineChart series={history ?? EMPTY} min={meta.min} max={meta.max} unit={meta.unit} thresholds={meta.thresholds} showStats />
      </>
    );
  }
  return <BooleanIndicator value={reading ? reading.value : null} label={meta.name} />;
}

/** Tarjeta de un widget de telemetría: cabecera (nombre + desanclar) + viz por tipo. */
export function TelemetryWidgetCard({
  testID,
  meta,
  reading,
  history,
  onUnpin,
  onOpen
}: TelemetryWidgetCardProps): React.JSX.Element {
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
