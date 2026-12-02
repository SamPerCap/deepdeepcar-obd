import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { getDisplayMeta, MAX_WIDGETS } from '@/lib/sensor_display_catalog';
import { TelemetryWidgetCard } from '@/components/TelemetryWidgetCard';
import type { TimedPoint } from '@/lib/sensor_status';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

export interface TelemetryWidgetGridProps {
  pinned: string[];
  readings?: Record<string, SensorReadingResponseDTO | null>; // default {}
  history?: Record<string, readonly TimedPoint[]>; // series para vizKind 'line'; default {}
  onUnpin?: (did: string) => void;
  onAddPress?: () => void; // navega a TelemetryAdvanced (huecos)
  onOpen?: (did: string) => void; // abre el detalle del sensor (RF4)
}

/** Hueco pulsable que invita a añadir telemetría (navega a la vista avanzada). */
function EmptySlot({ index, onPress }: { index: number; onPress?: () => void }): React.JSX.Element {
  return (
    <PressableScale
      testID={`telemetry-widget-empty-${index}`}
      accessibilityRole="button"
      onPress={onPress}
      style={styles.empty}
    >
      <Text style={styles.emptyLabel}>Añadir telemetría</Text>
    </PressableScale>
  );
}

/**
 * Grid ancable de hasta MAX_WIDGETS tarjetas (RF5). Presentación (casi) pura:
 * resuelve la meta por DID, NUNCA renderiza más de MAX_WIDGETS y rellena los
 * huecos con slots pulsables. DIDs sin meta se saltan (nº tarjetas ∈ [0,3]).
 */
export function TelemetryWidgetGrid({
  pinned,
  readings = {},
  history = {},
  onUnpin,
  onAddPress,
  onOpen
}: TelemetryWidgetGridProps): React.JSX.Element {
  const capped = pinned.slice(0, MAX_WIDGETS);
  const cards = capped
    .map((did) => ({ did, meta: getDisplayMeta(did) }))
    .filter((x): x is { did: string; meta: NonNullable<ReturnType<typeof getDisplayMeta>> } => x.meta !== undefined);
  const emptyCount = MAX_WIDGETS - cards.length;

  return (
    <View testID="telemetry-widget-grid" style={styles.grid}>
      {cards.map(({ did, meta }) => (
        <TelemetryWidgetCard
          key={did}
          testID={`telemetry-widget-${did}`}
          meta={meta}
          reading={readings[did] ?? null}
          history={history[did]}
          onUnpin={onUnpin ? () => onUnpin(did) : undefined}
          onOpen={onOpen ? () => onOpen(did) : undefined}
        />
      ))}
      {Array.from({ length: emptyCount }, (_, i) => (
        <EmptySlot key={`empty-${cards.length + i}`} index={cards.length + i} onPress={onAddPress} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    gap: spacing.md
  },
  empty: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderStyle: 'dashed',
    borderRadius: radii.md,
    padding: spacing.xl,
    alignItems: 'center'
  },
  emptyLabel: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  }
});
