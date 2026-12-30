import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import { identifiedRef, isIdentified } from '@/lib/identify_codes';
import { readingText } from '@/lib/sensor_value_format';
import { drivingRefs } from '@/lib/driving_refs';
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { useLivePins } from '@/hooks/useLivePins';
import { useLiveReadings } from '@/hooks/useLiveReadings';
import { usePollingActive } from '@/hooks/usePollingActive';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { useDeviceStore } from '@/store/device_store';
import { EcuSilentBanner } from '@/components/EcuSilentBanner';
import { CopilotToggle } from '@/components/CopilotToggle';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

/** Values shown in driving mode (P1-17). */
export const DRIVING_VALUES = 3;

/** P1-17: 2-3 large values and nothing else (no lists, filters or buttons). */
export function DrivingView({ refs, readings }: { refs: readonly string[]; readings: Record<string, SensorReadingResponseDTO | null> }): React.JSX.Element {
  return (
    <View testID="adv-driving-view" style={styles.drivingView}>
      <Text style={styles.drivingNote}>Modo conducción: solo lo esencial. Para el coche o activa el modo copiloto para ver todo.</Text>
      {refs.map((ref) => {
        const meta = getDisplayMeta(ref);
        if (!meta) return null;
        const r = readings[ref];
        // SPEC 0068: gear «3ª», bit fields and counters read as words; numbers keep the large unit.
        const numeric = meta.vizKind === 'gauge' || meta.vizKind === 'line';
        const value = !r ? '—' : numeric ? r.value.toFixed(meta.decimals) : readingText(meta, r.value);
        const unit = numeric ? meta.unit : '';
        return (
          <View key={ref} testID={`adv-driving-${ref}`} style={styles.drivingItem} accessible accessibilityLabel={`${meta.name}: ${value}${unit ? ` ${unit}` : ''}`}>
            <Text style={styles.drivingName}>{meta.name}</Text>
            <Text testID={`adv-driving-${ref}-value`} style={styles.drivingValue}>
              {value}
              {unit ? <Text style={styles.drivingUnit}> {unit}</Text> : null}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * SPEC 0073 — the driving view with its own polling (moved out of the removed En vivo list):
 * only the shown refs, through `useLiveReadings`, gated by focus/foreground; screen kept on
 * while connected. Mounted only by `DrivingLock` (driving, not co-pilot).
 */
export function DrivingPanel(): React.JSX.Element {
  const { sensors } = useIdentifiedCatalog();
  const { large, small } = useLivePins();
  const pinned = useMemo(() => [...large, ...small], [large, small]); // SPEC 0088: large pins first, then small
  const identified = useMemo(() => sensors.filter(isIdentified).map(identifiedRef), [sensors]);
  const refs = useMemo(() => drivingRefs(pinned, identified, DRIVING_VALUES), [pinned, identified]);
  const pollingActive = usePollingActive({ underLock: true });
  const readings = useLiveReadings(refs, undefined, undefined, pollingActive);
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  useKeepAwakeWhile(pollingActive && connected, 'driving-panel');
  return (
    <View testID="driving-panel" style={styles.panel}>
      <EcuSilentBanner />
      <CopilotToggle testID="driving-copilot" />
      <DrivingView refs={refs} readings={readings} />
    </View>
  );
}

const styles = StyleSheet.create({
  // flexGrow, never flex: the panel lives in a ScrollView and must not shrink below its content (it would overlap).
  panel: { flexGrow: 1, backgroundColor: colors.bg },
  drivingView: { flexGrow: 1, gap: spacing.sm, justifyContent: 'center' },
  drivingNote: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.body, textAlign: 'center' },
  drivingItem: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  drivingName: { flexShrink: 1, color: colors.muted, fontFamily: fonts.body, fontSize: typography.bodyLarge },
  drivingValue: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.valueLarge },
  drivingUnit: { color: colors.muted, fontSize: typography.title },
});
