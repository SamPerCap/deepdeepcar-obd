import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { PressableScale } from '@/components/ui/PressableScale';
import { PinToggle } from '@/components/PinToggle';
import { getDisplayMeta, readingTraffic } from '@/lib/sensor_display_catalog';
import { trafficBadge, statusA11yLabel } from '@/lib/status_badge';
import { readingText } from '@/lib/sensor_value_format';
import type { QuickPreset, QuickSelection } from '@/lib/quick_access';
import { colors, fonts, radii, spacing, touch, typography } from '@/theme/tokens';

export interface QuickAccessSectionProps {
  selection: QuickSelection;
  onSelect: (selection: QuickSelection) => void;
  /** Presets with at least one code on this car. */
  presets: readonly QuickPreset[];
  /** Refs shown as tiles (already capped); Home polls exactly these. */
  tiles: readonly string[];
  readings: Readonly<Record<string, SensorReadingResponseDTO | null | undefined>>;
  connected: boolean;
  isPinned: (ref: string) => boolean;
  onTogglePin: (ref: string) => void;
  onOpenSensor: (ref: string) => void;
  onSeeAll: () => void;
}

function Tile({ sensorRef, reading, connected, pinned, onOpen, onTogglePin }: {
  sensorRef: string;
  connected: boolean;
  reading: SensorReadingResponseDTO | null | undefined;
  pinned: boolean;
  onOpen: () => void;
  onTogglePin: () => void;
}): React.JSX.Element | null {
  const meta = getDisplayMeta(sensorRef);
  if (!meta) return null;
  // Disconnected: the last reading is stale, so no value and «No disponible» (never a stale «Correcto»).
  const value = connected && reading && Number.isFinite(reading.value) ? reading.value : null;
  // SPEC 0068: gear, fuel type, bit fields and odometers read as words or grouped numbers.
  const text = value === null ? '—' : readingText(meta, value);
  const badge = trafficBadge(readingTraffic(meta, value));
  return (
    <View style={styles.tile}>
      <PressableScale
        testID={`home-quick-tile-${sensorRef}`}
        accessibilityRole="button"
        accessibilityLabel={statusA11yLabel(badge, meta.name, text)}
        onPress={onOpen}
        style={styles.tileMain}
      >
        <Text style={styles.tileName} numberOfLines={2}>
          {meta.name}
        </Text>
        <Text testID={`home-quick-value-${sensorRef}`} style={styles.tileValue} numberOfLines={1}>
          {text}
        </Text>
        <Text testID={`home-quick-state-${sensorRef}`} style={[styles.tileState, { color: badge.color }]}>
          {`${badge.icon} ${badge.word}`}
        </Text>
      </PressableScale>
      <PinToggle testID={`home-quick-pin-${sensorRef}`} pinned={pinned} name={meta.name} onToggle={onTogglePin} />
    </View>
  );
}

/**
 * SPEC 0058/0074: small pins on En vivo. Chips switch between the small pins («Fijados») and the presets
 * (non-destructive); tiles show live values with the state in word + icon.
 */
export function QuickAccessSection(props: QuickAccessSectionProps): React.JSX.Element {
  const { selection, onSelect, presets, tiles, readings, connected, isPinned, onTogglePin, onOpenSensor, onSeeAll } = props;
  const chips: ReadonlyArray<{ id: QuickSelection; label: string }> = [{ id: 'favorites', label: 'Fijados' }, ...presets.map((p) => ({ id: p.id, label: p.label }))];
  return (
    <View testID="home-quick-access" style={styles.wrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {chips.map((c) => {
          const active = c.id === selection;
          return (
            <PressableScale
              key={c.id}
              testID={`home-quick-chip-${c.id}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => onSelect(c.id)}
              style={[styles.chip, active && styles.chipActive]}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
            </PressableScale>
          );
        })}
      </ScrollView>
      {tiles.length === 0 ? (
        <Text testID="home-quick-empty" style={styles.muted}>
          {selection === 'favorites'
            ? 'Aún no has fijado datos pequeños. Fíjalos con el alfiler en Datos → Sensores o en el detalle de un dato.'
            : 'Tu coche no ofrece ninguno de estos datos.'}
        </Text>
      ) : (
        <View style={styles.grid}>
          {tiles.map((ref) => (
            <Tile
              key={ref}
              sensorRef={ref}
              reading={readings[ref]}
              connected={connected}
              pinned={isPinned(ref)}
              onOpen={() => onOpenSensor(ref)}
              onTogglePin={() => onTogglePin(ref)}
            />
          ))}
        </View>
      )}
      {!connected && tiles.length > 0 ? (
        <Text testID="home-quick-offline" style={styles.muted}>
          Sin conexión: los valores aparecen al conectar el adaptador.
        </Text>
      ) : null}
      {selection === 'favorites' ? (
        <PressableScale testID="home-quick-see-favorites" accessibilityRole="button" onPress={onSeeAll} style={styles.link}>
          <Text style={styles.linkText}>Ver todos los fijados</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  chips: { gap: spacing.sm, alignItems: 'center' },
  chip: {
    minHeight: touch.minTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  chipText: { color: colors.muted, fontSize: typography.caption },
  chipTextActive: { color: colors.accent, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingLeft: spacing.md
  },
  tileMain: { flex: 1, paddingVertical: spacing.md, gap: spacing.xs, minHeight: touch.minTarget },
  tileName: { color: colors.muted, fontSize: typography.caption },
  tileValue: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.valueCompact },
  tileState: { fontSize: typography.caption, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: typography.caption },
  link: { minHeight: touch.minTarget, justifyContent: 'center' },
  linkText: { color: colors.accent, fontSize: typography.body }
});
