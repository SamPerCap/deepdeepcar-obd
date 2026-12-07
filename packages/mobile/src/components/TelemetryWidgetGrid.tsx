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
  history?: Record<string, readonly TimedPoint[]>; // series for vizKind 'line'; default {}
  onUnpin?: (did: string) => void;
  onAddPress?: () => void; // opens Datos → Sensores (slots, SPEC 0073)
  onOpen?: (did: string) => void; // opens the sensor detail (RF4)
}

/** Tappable slot inviting the user to add telemetry (navigates to the advanced view). */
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
 * Pinnable grid of up to MAX_WIDGETS cards (RF5). (Almost) pure presentation:
 * resolves the meta by DID, NEVER renders more than MAX_WIDGETS and fills the
 * empty slots with tappable placeholders. DIDs without meta are skipped (card count ∈ [0,3]).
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
