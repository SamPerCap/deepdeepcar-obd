import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EmptyState } from '@/components/ui/EmptyState';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Collapsible, Group } from '@/components/ui/SettingsGroup';
import { errorMeta } from '@/lib/error_meta';
import { dateTimeLabel, formatDuration } from '@/lib/history_timeline';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { TRIP_COMPARE_DISCLAIMER, comparisonSummary, differenceText, type SignalDifference, type TripComparison } from '@/lib/trip_compare';
import { compareStoredTrips, listComparableTrips } from '@/services/trip_compare_service';
import type { StoredTripSummary } from '@/services/trip_repository';
import { colors, fonts, radii, spacing, touch, typography } from '@/theme/tokens';

const label = (t: StoredTripSummary): string => dateTimeLabel(t.startedAt, Date.now());

/** Pure: tapping a chosen trip clears it; a third one replaces the one chosen first. */
export function togglePick(picked: readonly number[], id: number): number[] {
  return picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id].slice(-2);
}

/** SPEC 0087 A — pick two recorded trips and see what differs under like conditions. No connection needed. */
export function TripCompareScreen(): React.JSX.Element {
  const [trips, setTrips] = useState<StoredTripSummary[] | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ older: StoredTripSummary; newer: StoredTripSummary; comparison: TripComparison } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const fail = useCallback((what: string, e: unknown) => {
    logError('TripCompare', what, errorMeta(e));
    if (mounted.current) setError(humanizeError(e));
  }, []);

  useEffect(() => {
    mounted.current = true;
    listComparableTrips()
      .then((t) => mounted.current && setTrips(t))
      .catch((e: unknown) => fail('list failed', e));
    return () => {
      mounted.current = false;
    };
  }, [fail]);

  const pick = (id: number): void => {
    setPicked((p) => togglePick(p, id));
    setOutcome(null);
    setError(null);
  };

  const compare = (): void => {
    const [older, newer] = (trips ?? []).filter((t) => picked.includes(t.id)).sort((a, b) => a.startedAt - b.startedAt);
    if (!older || !newer) return;
    setBusy(true);
    setError(null);
    compareStoredTrips(older.id, newer.id)
      .then((comparison) => mounted.current && setOutcome({ older, newer, comparison }))
      .catch((e: unknown) => fail('compare failed', e))
      .finally(() => mounted.current && setBusy(false));
  };

  if (trips !== null && trips.length < 2) {
    return (
      <View testID="trip-compare" style={styles.screen}>
        <EmptyState
          testID="trip-compare-empty"
          icon="git-compare-outline"
          title={trips.length === 0 ? 'No hay viajes registrados' : 'Solo hay un viaje registrado'}
          body="Hacen falta dos viajes terminados. Regístralos desde En vivo, con «Registro de viaje»."
        />
      </View>
    );
  }

  const ready = picked.length === 2 && !busy;
  return (
    <ScrollView testID="trip-compare" style={styles.screen} contentContainerStyle={styles.content}>
      <SectionHeader first icon="car-outline" title="Elige dos viajes" subtitle="Mejor si la ruta es parecida" />
      {trips === null && !error ? <Text style={styles.muted}>Cargando…</Text> : null}
      <Group>
        {(trips ?? []).map((t, i) => {
          const on = picked.includes(t.id);
          return (
            <PressableScale
              key={t.id}
              testID={`trip-compare-pick-${t.id}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: busy }}
              disabled={busy}
              onPress={() => pick(t.id)}
              style={[styles.row, i > 0 && styles.divider]}
            >
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? colors.accent : colors.muted} />
              <View style={styles.rowText}>
                <Text style={styles.rowTitle}>{label(t)}</Text>
                <Text style={styles.muted}>{formatDuration((t.endedAt ?? t.startedAt) - t.startedAt)}</Text>
              </View>
            </PressableScale>
          );
        })}
      </Group>
      <PressableScale testID="trip-compare-run" accessibilityRole="button" accessibilityState={{ disabled: !ready, busy }} disabled={!ready} onPress={compare} style={[styles.button, !ready && styles.buttonDisabled]}>
        {busy ? <ActivityIndicator color={colors.accent} /> : <Text style={[styles.buttonLabel, !ready && styles.buttonLabelDisabled]}>Comparar</Text>}
      </PressableScale>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {outcome ? <Outcome {...outcome} /> : null}
    </ScrollView>
  );
}

function Outcome({ older, newer, comparison }: { older: StoredTripSummary; newer: StoredTripSummary; comparison: TripComparison }): React.JSX.Element {
  const { different, similar, insufficient } = comparison;
  return (
    <View testID="trip-compare-result" style={styles.result}>
      <Text testID="trip-compare-summary" style={styles.summary}>
        {comparisonSummary(comparison)}
      </Text>
      <Text style={styles.muted}>{`Primero: ${label(older)}. Después: ${label(newer)}.`}</Text>
      {different.length > 0 ? (
        <Group>
          <Differences items={different} />
        </Group>
      ) : null}
      {similar.length > 0 ? (
        <Collapsible testID="trip-compare-similar" toggleTestID="trip-compare-similar-toggle" icon="remove-outline" title="Sin diferencia clara" subtitle={`${similar.length}: la variación es la normal de la señal`}>
          <Differences items={similar} />
        </Collapsible>
      ) : null}
      {insufficient.length > 0 ? (
        <Collapsible testID="trip-compare-insufficient" toggleTestID="trip-compare-insufficient-toggle" icon="help-outline" title="Sin datos suficientes" subtitle={`${insufficient.length}: pocas lecturas en condiciones parecidas`}>
          <Text style={styles.muted}>{insufficient.map((s) => s.name).join(', ')}</Text>
        </Collapsible>
      ) : null}
      <MoreInfo testID="trip-compare-info">{TRIP_COMPARE_DISCLAIMER}</MoreInfo>
    </View>
  );
}

function Differences({ items }: { items: readonly SignalDifference[] }): React.JSX.Element {
  return (
    <>
      {items.map((d, i) => (
        <View key={d.ref} testID={`trip-compare-${d.ref}`} accessible style={[styles.difference, i > 0 && styles.divider]}>
          <Text style={styles.rowTitle}>{d.name}</Text>
          <Text style={styles.values}>{differenceText(d)}</Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 64, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, fontWeight: '600' },
  muted: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
  error: { color: colors.danger, fontFamily: fonts.body, fontSize: typography.body, marginTop: spacing.md },
  button: {
    minHeight: touch.minTarget,
    marginTop: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.accentLine,
    backgroundColor: colors.accentDim
  },
  buttonDisabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  buttonLabel: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.body },
  buttonLabelDisabled: { color: colors.muted },
  result: { marginTop: spacing.section, gap: spacing.md },
  summary: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.cardTitle, fontWeight: '700' },
  difference: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.xs },
  values: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body }
});
