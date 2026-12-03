import React, { useContext, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NavigationContext } from '@react-navigation/native';
import { PressableScale } from '@/components/ui/PressableScale';
import { cardStyle } from '@/components/ui/Card';
import { loadExplorerItems } from '@/services/explorer_catalog';
import { countSensors, COUNTER_FILTERS, SENSORS_FILTER_LABELS, type CounterFilter, type SensorCounts, type SensorsFilter } from '@/lib/sensors_view';
import { colors, fonts, radii, spacing, touch, typography, weights } from '@/theme/tokens';

const VALUE: Record<CounterFilter, (c: SensorCounts) => number> = {
  available: (c) => c.available,
  protected: (c) => c.protected,
  not_compatible: (c) => c.notCompatible,
  unidentified: (c) => c.unidentified
};

/**
 * Discovery-based counts (no live readings), reloaded every time the screen regains
 * focus: a discovery run in Settings or a retry in Sensores shows up on return.
 */
function useSensorCounts(): SensorCounts | null {
  const navigation = useContext(NavigationContext);
  const [counts, setCounts] = useState<SensorCounts | null>(null);
  useEffect(() => {
    let cancelled = false;
    const load = (): void => {
      void loadExplorerItems().then((items) => {
        if (!cancelled) setCounts(countSensors(items, {}));
      });
    };
    load();
    const off = navigation?.addListener('focus', load);
    return () => {
      cancelled = true;
      off?.();
    };
  }, [navigation]);
  return counts;
}

/**
 * SPEC 0058: Home entry to «Sensores». The four counters open the view already
 * filtered; the button opens everything. Counters are words + numbers, never colour only.
 */
export function SensorsSummaryCard({ onOpen }: { onOpen: (filter?: SensorsFilter) => void }): React.JSX.Element {
  const counts = useSensorCounts();
  const total = counts?.total ?? 0;
  return (
    <View testID="home-sensors-card" style={[cardStyle.card, styles.card]}>
      <View style={styles.header}>
        <Text style={styles.title}>Sensores de tu coche</Text>
        <Text testID="home-sensors-total" style={styles.total}>
          {counts ? total : '—'}
        </Text>
      </View>
      {counts && total === 0 ? (
        <Text testID="home-sensors-none" style={styles.muted}>
          Aún no se han detectado. Conecta el adaptador y usa «Detectar sensores de mi coche» en Ajustes.
        </Text>
      ) : (
        <View style={styles.counters}>
          {COUNTER_FILTERS.map((f) => {
            const value = counts ? VALUE[f](counts) : 0;
            const label = SENSORS_FILTER_LABELS[f];
            return (
              <PressableScale
                key={f}
                testID={`home-sensors-${f}`}
                accessibilityRole="button"
                accessibilityLabel={`${value} ${label}. Ver en Sensores`}
                disabled={!counts}
                onPress={() => onOpen(f)}
                style={styles.counter}
              >
                <Text style={styles.counterValue}>{counts ? value : '—'}</Text>
                <Text style={styles.counterLabel} numberOfLines={2}>
                  {label}
                </Text>
              </PressableScale>
            );
          })}
        </View>
      )}
      <PressableScale testID="home-open-explorer" accessibilityRole="button" onPress={() => onOpen()} style={styles.open}>
        <Text style={styles.openLabel}>Ver todos los sensores</Text>
        <Text style={styles.muted}>Por categoría o por centralita, con su estado</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.fg, fontSize: typography.cardTitle, fontWeight: weights.cardTitle, flexShrink: 1 },
  total: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.value },
  counters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  counter: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: touch.minTarget,
    backgroundColor: colors.surface2,
    borderRadius: radii.sm,
    padding: spacing.md,
    gap: spacing.xs
  },
  counterValue: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.valueCompact },
  counterLabel: { color: colors.muted, fontSize: typography.caption },
  open: {
    minHeight: touch.minTarget,
    borderRadius: radii.md,
    padding: spacing.lg,
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
    borderWidth: StyleSheet.hairlineWidth
  },
  openLabel: { color: colors.accent, fontSize: typography.cardTitle, fontWeight: weights.cardTitle },
  muted: { color: colors.muted, fontSize: typography.caption }
});
