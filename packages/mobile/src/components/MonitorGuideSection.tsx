import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { HealthSection, StatusRow, sectionStyles } from '@/components/HealthSection';
import { FadeIn } from '@/components/ui/FadeIn';
import { MONITOR_LABEL } from '@/core/value_objects/readiness';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { MONITOR_GUIDE_DISCLAIMER, MONITOR_GUIDE_SAFETY, buildMonitorGuide } from '@/lib/monitor_guide';
import type { StatusBadge } from '@/lib/status_badge';
import { readMonitors } from '@/services/health_actions';
import { colors, spacing } from '@/theme/tokens';

/** Not a fault: the self-test has simply not finished. */
const PENDING: StatusBadge = { word: 'Pendiente', icon: '…', color: colors.warn };

/** SPEC 0087 C — incomplete emission monitors and how they are usually completed. Hidden while driving. */
export function MonitorGuideSection({ connected, driving }: { connected: boolean; driving: boolean }): React.JSX.Element {
  const { busy, result, error, trigger } = useAsyncAction('MonitorGuide', readMonitors);
  const guide = useMemo(() => (result ? buildMonitorGuide(result) : null), [result]);
  return (
    <HealthSection
      testID="health-monitors"
      title="Autodiagnósticos para la ITV"
      summary="Cuáles faltan y qué conducción suele completarlos"
      actionLabel="Comprobar"
      onAction={trigger}
      busy={busy}
      disabled={!connected || driving}
      disclaimer={MONITOR_GUIDE_DISCLAIMER}
    >
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {guide && !driving ? (
        <FadeIn>
          <Text testID="health-monitors-headline" style={sectionStyles.body}>
            {guide.headline}
          </Text>
          {guide.notes.map((n) => (
            <Text key={n} style={sectionStyles.muted}>
              {n}
            </Text>
          ))}
          {guide.items.map(({ id, advice }) => (
            <StatusRow
              key={id}
              testID={`health-monitors-${id}`}
              label={MONITOR_LABEL[id]}
              detail={advice ? `${advice.checks}\n${advice.driving}` : undefined}
              badge={PENDING}
            />
          ))}
          {guide.items.some((i) => i.advice) ? (
            <View style={styles.safety}>
              <Text testID="health-monitors-safety" style={sectionStyles.body}>
                {MONITOR_GUIDE_SAFETY}
              </Text>
              <Text style={sectionStyles.muted}>Es una orientación general y varía según el coche.</Text>
            </View>
          ) : null}
        </FadeIn>
      ) : null}
    </HealthSection>
  );
}

const styles = StyleSheet.create({ safety: { marginTop: spacing.sm } });
