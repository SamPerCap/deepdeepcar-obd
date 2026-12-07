import React, { useMemo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { hitCountsByUnit, sweepSummaryLine, sweepUnitRows } from '@/lib/did_sweep_progress';
import { useDidSweepStore } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { colors, spacing, touch, typography } from '@/theme/tokens';

/**
 * SPEC 0071 RF6 — one line while connected: «Exploración: Cuadro 100 % · Motor 34 %». SPEC 0077: a
 * global strip above every tab (`withTabBar`); `onPress` opens Coche → Centralitas «Avanzado». Reads
 * the overview the background runner keeps in the store; renders nothing before it is loaded or when
 * every unit is complete and nothing runs (nothing left to report).
 */
export function SweepSummaryLine({ onPress }: { onPress?: () => void } = {}): React.JSX.Element | null {
  const connected = useDeviceStore((s) => s.activeSession !== null);
  const overview = useDidSweepStore((s) => s.overview);
  const running = useDidSweepStore((s) => s.running);
  const runningEcu = useDidSweepStore((s) => s.runningEcu);
  const rows = useMemo(
    () =>
      overview
        ? sweepUnitRows({ present: overview.present, progress: overview.progress, hitCounts: hitCountsByUnit(overview.hits), order: overview.order, runningEcu: running ? runningEcu : null })
        : [],
    [overview, running, runningEcu]
  );
  const line = sweepSummaryLine(rows);
  const allDone = rows.length > 0 && rows.every((r) => r.state === 'done' || r.state === 'absent');
  if (!connected || !line || (allDone && !running)) return null;
  return (
    <PressableScale testID="sweep-strip" accessibilityRole="button" accessibilityLabel={`${line}. Abrir la exploración`} disabled={!onPress} onPress={onPress} style={styles.strip}>
      <Text testID="home-sweep-summary" style={styles.line} numberOfLines={1}>
        {line}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  strip: { minHeight: touch.minTarget, justifyContent: 'center', paddingHorizontal: spacing.lg, backgroundColor: colors.surface, borderBottomColor: colors.border, borderBottomWidth: 1 },
  line: { color: colors.muted, fontSize: typography.caption }
});
