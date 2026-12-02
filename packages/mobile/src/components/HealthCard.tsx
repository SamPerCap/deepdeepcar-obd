import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

export type HealthState = 'ok' | 'warn' | 'danger' | 'nodata';

export interface HealthCardProps {
  /** Required: root testID; sub-elements derive `${testID}-value` / `-status` / `-bar-fill`. */
  testID: string;
  label: string;
  /** Value to show; ignored in 'nodata' and '—' is drawn. */
  value?: string;
  unit?: string;
  /** Defaults to 'nodata'. */
  state?: HealthState;
  /** Bar fill 0..1; defaults to 0. Always 0 in 'nodata'. */
  fraction?: number;
}

/** Status chip text per state. */
export const HEALTH_STATUS_LABELS: Record<HealthState, string> = {
  ok: 'Correcto',
  warn: 'Revisar',
  danger: 'Problema',
  nodata: 'No disponible',
};

/** UI step 5b: text icon per state (same set as `status_badge`), so it does not rely on color. */
export const HEALTH_STATUS_ICONS: Record<HealthState, string> = { ok: '✓', warn: '!', danger: '✕', nodata: '?' };

/** Chip color per state. 'nodata' → muted (no alarm color). */
export const HEALTH_STATUS_COLORS: Record<HealthState, string> = {
  ok: colors.success,
  warn: colors.warn,
  danger: colors.danger,
  nodata: colors.muted,
};

/**
 * Health card (battery, coolant…). In 'nodata' (HomeScreen usage)
 * draws '—', no unit, a "Sin datos" chip and an empty bar. Pure presentation.
 */
export function HealthCard({
  testID,
  label,
  value,
  unit,
  state = 'nodata',
  fraction = 0,
}: HealthCardProps): React.JSX.Element {
  const isNodata = state === 'nodata';
  const displayValue = isNodata ? '—' : value ?? '—';
  const fillFraction = isNodata ? 0 : fraction;

  return (
    <View testID={testID} style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
        <Text
          testID={`${testID}-status`}
          accessibilityLabel={`${label}: ${HEALTH_STATUS_LABELS[state]}`}
          style={[styles.status, { color: HEALTH_STATUS_COLORS[state] }]}
        >
          {`${HEALTH_STATUS_ICONS[state]} ${HEALTH_STATUS_LABELS[state]}`}
        </Text>
      </View>
      <View style={styles.valueRow}>
        <Text testID={`${testID}-value`} style={styles.value}>
          {displayValue}
        </Text>
        {!isNodata && unit != null && <Text style={styles.unit}>{unit}</Text>}
      </View>
      <View style={styles.track}>
        <View testID={`${testID}-bar-fill`} style={[styles.barFill, { width: `${fillFraction * 100}%` }]} />
      </View>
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
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    color: colors.muted,
    fontSize: typography.caption,
  },
  status: {
    fontSize: typography.caption,
    fontFamily: fonts.mono,
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  value: {
    fontFamily: fonts.mono,
    color: colors.fg,
    fontSize: typography.valueCompact,
  },
  unit: {
    color: colors.muted,
    fontSize: typography.caption,
    marginBottom: spacing.xs,
  },
  track: {
    height: 6,
    backgroundColor: colors.surface2,
    borderRadius: radii.pill,
    marginTop: spacing.md,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
  },
});
