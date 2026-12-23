import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { EmptyState } from '@/components/ui/EmptyState';
import type { HistoryScreenProps } from '@/navigation/types';
import { listRecordings } from '@/services/session_recording_repository';
import { listHistoryEvents } from '@/services/history_repository';
import { buildTimeline, groupByDay, historyItemStatus, historyItemText, type HistoryDay, type HistoryItem } from '@/lib/history_timeline';
import { trafficBadge } from '@/lib/status_badge';
import { humanizeError } from '@/lib/humanize_error';
import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import { colors, spacing, fonts, typography } from '@/theme/tokens';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Group, ListRow } from '@/components/ui/SettingsGroup';

const time = (t: number): string => {
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * UI evolution, step 3 - History tab: a timeline per day (Hoy, Ayer, date)
 * with recordings, checks, fault readings and reports. Each row opens `HistoryDetail`.
 */
export function HistoryScreen(props?: Pick<Partial<HistoryScreenProps>, 'navigation'>): React.JSX.Element {
  const navigation = props?.navigation;
  const [days, setDays] = useState<HistoryDay[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    try {
      const [recordings, events] = await Promise.all([listRecordings(), listHistoryEvents()]);
      if (!mounted.current) return;
      setDays(groupByDay(buildTimeline(recordings, events), Date.now()));
      setError(null);
    } catch (e) {
      logError('HistoryScreen', 'load failed', errorMeta(e));
      if (mounted.current) setError(humanizeError(e));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const unsubscribe = navigation?.addListener?.('focus', () => void load());
    return () => {
      mounted.current = false;
      unsubscribe?.();
    };
  }, [load, navigation]);

  const open = (item: HistoryItem) => navigation?.navigate('HistoryDetail', { kind: item.kind, id: item.id });

  // SPEC 0087: trips are not timeline entries, so the way in is shown with an empty history too.
  const compareTrips = (
    <Group>
      <ListRow testID="history-compare-trips" icon="git-compare-outline" title="Comparar viajes" subtitle="Dos viajes registrados, en condiciones parecidas" onPress={() => navigation?.navigate('TripCompare')} />
    </Group>
  );

  if (days !== null && days.length === 0 && !error) {
    return (
      <View testID="history-screen" style={styles.screen}>
        <View style={styles.compareAlone}>{compareTrips}</View>
        <EmptyState
          testID="history-empty"
          icon="time-outline"
          title="Aún no hay historial"
          body={[
            'Aquí aparecen las lecturas de averías, los chequeos de salud, los informes PDF y las sesiones grabadas. Todavía no se ha guardado ninguno en este móvil.',
            'Las sesiones solo se graban con «Grabar sesiones» activado en Ajustes.',
          ]}
          action={{ testID: 'history-empty-demo', label: 'Probar con la demo o el simulador', onPress: () => navigation?.navigate('Settings') }}
        />
      </View>
    );
  }

  return (
    <ScrollView testID="history-screen" style={styles.screen} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.compare}>{compareTrips}</View>
      {days?.map((day, dayIndex) => (
        <View key={day.key} testID={`history-day-${day.key}`}>
          <SectionHeader first={dayIndex === 0} icon="calendar-outline" title={day.label} subtitle={day.items.length === 1 ? '1 registro' : `${day.items.length} registros`} />
          <Group>
          {day.items.map((item, itemIndex) => {
            const { title, detail } = historyItemText(item);
            const status = historyItemStatus(item);
            const badge = status ? trafficBadge(status) : null;
            return (
              <PressableScale
                key={item.key}
                testID={`history-item-${item.key}`}
                accessibilityRole="button"
                accessibilityLabel={`${title}, ${time(item.at)}${badge ? `, ${badge.word}` : ''}, ${detail}`}
                onPress={() => open(item)}
                style={[styles.row, itemIndex > 0 && styles.rowDivider]}
              >
                <Text style={styles.time}>{time(item.at)}</Text>
                <View style={styles.rowText}>
                  <Text style={styles.rowTitle}>{title}</Text>
                  {badge ? (
                    <Text testID={`history-item-${item.key}-status`} style={[styles.rowStatus, { color: badge.color }]}>
                      {`${badge.icon} ${badge.word}`}
                    </Text>
                  ) : null}
                  <Text style={styles.rowDetail}>{detail}</Text>
                </View>
                <Text style={styles.chevron}>›</Text>
              </PressableScale>
            );
          })}
          </Group>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },


  compare: { marginBottom: spacing.section },
  compareAlone: { padding: spacing.lg },
  error: { color: colors.danger, fontSize: typography.body },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
  time: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body },
  rowText: { flex: 1, gap: 2 },
  rowStatus: { fontSize: typography.caption, fontWeight: '700' },
  rowTitle: { color: colors.fg, fontSize: typography.body, fontWeight: '600' },
  rowDetail: { color: colors.muted, fontSize: typography.caption },
  chevron: { color: colors.muted, fontSize: typography.title }

});
