import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { colors, spacing, radii, fonts, typography, touch, weights } from '@/theme/tokens';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { cardStyle } from '@/components/ui/Card';
import { statusA11yLabel, type StatusBadge } from '@/lib/status_badge';

/**
 * Tarjeta común de las secciones de la pantalla de salud (SPEC 0046+). UI paso 7: título de
 * tarjeta (18, negrita), una línea corta (`summary`) y el descargo plegado en «Más info».
 */
export function HealthSection(props: {
  testID: string;
  title: string;
  summary?: string;
  actionLabel: string;
  onAction: () => void;
  busy: boolean;
  disabled?: boolean;
  disclaimer?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const disabled = props.busy || props.disabled === true;
  return (
    <View testID={props.testID} style={[cardStyle.card, styles.card]}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {props.title}
        </Text>
        <PressableScale
          testID={`${props.testID}-action`}
          accessibilityRole="button"
          accessibilityLabel={`${props.actionLabel}: ${props.title}`}
          accessibilityState={{ disabled, busy: props.busy }}
          disabled={disabled}
          onPress={props.onAction}
          style={[styles.button, disabled && styles.buttonDisabled]}
        >
          {props.busy ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Text style={[styles.buttonLabel, disabled && styles.buttonLabelDisabled]}>{props.actionLabel}</Text>
          )}
        </PressableScale>
      </View>
      {props.summary ? <Text style={styles.summary}>{props.summary}</Text> : null}
      {props.children}
      {props.disclaimer ? <MoreInfo testID={`${props.testID}-disclaimer`}>{props.disclaimer}</MoreInfo> : null}
    </View>
  );
}

/**
 * Fila de estado (auditoría U6): icono + palabra + color, nunca solo color, y
 * `accessibilityLabel` completo para TalkBack.
 */
export function StatusRow(props: { testID?: string; label: string; detail?: string; badge: StatusBadge }): React.JSX.Element {
  const { badge } = props;
  return (
    <View
      testID={props.testID}
      style={styles.row}
      accessible
      accessibilityLabel={statusA11yLabel(badge, props.label, props.detail)}
    >
      <View testID={props.testID ? `${props.testID}-badge` : undefined} style={[styles.badge, { borderColor: badge.color }]}>
        <Text style={[styles.badgeIcon, { color: badge.color }]}>{badge.icon}</Text>
        <Text style={[styles.badgeWord, { color: badge.color }]}>{badge.word}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{props.label}</Text>
        {props.detail ? <Text style={styles.rowDetail}>{props.detail}</Text> : null}
      </View>
    </View>
  );
}

export const sectionStyles = StyleSheet.create({
  muted: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption, marginTop: spacing.sm },
  body: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, marginTop: spacing.sm },
  error: { color: colors.danger, fontFamily: fonts.body, fontSize: typography.body, marginTop: spacing.sm },
  subtitle: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.caption, marginTop: spacing.md },
  secondaryButton: {
    minHeight: touch.minTarget,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md
  },
  secondaryButtonLabel: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body }
});

const styles = StyleSheet.create({
  card: { marginHorizontal: spacing.lg, marginBottom: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.cardTitle, fontWeight: weights.cardTitle, flex: 1 },
  summary: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption, marginTop: spacing.xs },
  button: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    minHeight: touch.minTarget,
    minWidth: 104,
    alignItems: 'center',
    justifyContent: 'center'
  },
  // P1-13: deshabilitado con colores propios, no con opacidad 0,5 (ilegible al sol).
  buttonDisabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  buttonLabel: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.body },
  buttonLabelDisabled: { color: colors.muted },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginTop: spacing.md },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    minWidth: 92
  },
  badgeIcon: { fontFamily: fonts.mono, fontSize: typography.caption, fontWeight: '700' },
  badgeWord: { fontFamily: fonts.body, fontSize: typography.caption, fontWeight: '600' },
  rowText: { flex: 1 },
  rowLabel: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body },
  rowDetail: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption }
});
