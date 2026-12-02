import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

export type HealthState = 'ok' | 'warn' | 'danger' | 'nodata';

export interface HealthCardProps {
  /** Requerido: raíz testID; sub-elementos derivan `${testID}-value` / `-status` / `-bar-fill`. */
  testID: string;
  label: string;
  /** Valor a mostrar; en 'nodata' se ignora y se pinta '—'. */
  value?: string;
  unit?: string;
  /** Por defecto 'nodata'. */
  state?: HealthState;
  /** Relleno de barra 0..1; por defecto 0. En 'nodata' siempre 0. */
  fraction?: number;
}

/** Texto del chip de estado por estado. */
export const HEALTH_STATUS_LABELS: Record<HealthState, string> = {
  ok: 'Correcto',
  warn: 'Revisar',
  danger: 'Problema',
  nodata: 'No disponible',
};

/** UI paso 5b: icono de texto por estado (mismo juego que `status_badge`), para no depender del color. */
export const HEALTH_STATUS_ICONS: Record<HealthState, string> = { ok: '✓', warn: '!', danger: '✕', nodata: '?' };

/** Color del chip por estado. 'nodata' → muted (sin color de alarma). */
export const HEALTH_STATUS_COLORS: Record<HealthState, string> = {
  ok: colors.success,
  warn: colors.warn,
  danger: colors.danger,
  nodata: colors.muted,
};

/**
 * Tarjeta de salud (batería, refrigerante…). En 'nodata' (uso de HomeScreen)
 * pinta '—', sin unidad, chip "Sin datos" y barra vacía. Presentación pura.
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
