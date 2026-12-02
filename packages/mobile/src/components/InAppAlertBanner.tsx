import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { FadeIn } from '@/components/ui/FadeIn';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAlertStore } from '@/store/alert_store';
import { alertAdvice, alertBadge } from '@/lib/alert_view';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';

/**
 * Auditoría P1-18 — la alerta más grave, dentro de la app y sobre cualquier
 * pantalla: palabra + icono + color, qué hacer y botón grande para descartarla.
 * No depende del permiso de notificaciones.
 */
export function InAppAlertBanner(): React.JSX.Element | null {
  const alert = useAlertStore((s) => s.alerts[0]);
  const count = useAlertStore((s) => s.alerts.length);
  const dismiss = useAlertStore((s) => s.dismiss);
  const insets = useSafeAreaInsets();
  if (!alert) return null;
  const badge = alertBadge(alert.level);
  return (
    <FadeIn
      key={alert.id}
      from="above"
      testID="in-app-alert"
      style={[styles.wrap, { top: insets.top + spacing.sm, borderColor: badge.color }]}
      accessibilityRole="alert"
      accessibilityLiveRegion={alert.level === 'critical' ? 'assertive' : 'polite'}
      accessibilityLabel={`${badge.word}. ${alert.title}. ${alert.body} ${alertAdvice(alert.level)}`}
    >
      <Text testID="in-app-alert-level" style={[styles.level, { color: badge.color }]}>
        {badge.icon} {badge.word}
        {count > 1 ? ` · ${count} alertas` : ''}
      </Text>
      <Text style={styles.title}>{alert.title}</Text>
      <Text style={styles.body}>{alert.body}</Text>
      <Text testID="in-app-alert-advice" style={styles.advice}>
        {alertAdvice(alert.level)}
      </Text>
      <PressableScale testID="in-app-alert-dismiss" accessibilityRole="button" onPress={() => dismiss(alert.id)} style={styles.button}>
        <Text style={styles.buttonLabel}>Entendido</Text>
      </PressableScale>
    </FadeIn>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    backgroundColor: colors.surface2,
    borderWidth: 2,
    borderRadius: radii.md,
    padding: spacing.lg,
    elevation: 8
  },
  level: { fontFamily: fonts.mono, fontSize: typography.body, fontWeight: '700' },
  title: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.title, marginTop: spacing.xs },
  body: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, marginTop: spacing.xs },
  advice: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.bodyLarge, fontWeight: '600', marginTop: spacing.sm },
  button: {
    minHeight: touch.minTarget,
    marginTop: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.accentDim,
    borderWidth: 1,
    borderColor: colors.accentLine,
    alignItems: 'center',
    justifyContent: 'center'
  },
  buttonLabel: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.body }
});
