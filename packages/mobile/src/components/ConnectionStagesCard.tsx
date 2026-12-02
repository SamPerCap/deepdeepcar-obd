import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { FadeIn } from '@/components/ui/FadeIn';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { connectionStepsView, type ConnectionProgress, type StepState } from '@/lib/connection_stages';

const STEP_COLOR: Readonly<Record<StepState, string>> = {
  done: colors.success,
  active: colors.accent,
  failed: colors.danger,
  pending: colors.muted
};

/**
 * UI paso 5a — secuencia real de la conexión (icono + texto por paso, no solo color). En fallo:
 * último paso correcto, causa en lenguaje claro (`humanizeError`) y botón Reintentar.
 */
export function ConnectionStagesCard({ progress, onRetry }: { progress: ConnectionProgress; onRetry?: () => void }): React.JSX.Element {
  const view = connectionStepsView(progress);
  return (
    <View testID="connection-stages" style={styles.panel} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{view.failure ? 'No se pudo conectar' : view.finished ? 'Conectado' : 'Conectando'}</Text>
      {view.steps.map((s) => (
        <View key={s.stage} testID={`connection-stage-${s.stage}`} style={styles.row} accessibilityLabel={`${s.label}: ${stateWord(s.state)}`}>
          <Text style={[styles.icon, { color: STEP_COLOR[s.state] }]}>{s.icon}</Text>
          <Text style={[styles.label, s.state === 'pending' && styles.pending, s.state === 'failed' && styles.failed]}>{s.label}</Text>
          {progress.detail && s.stage === progress.stage && !view.failure ? <Text style={styles.detail}>{progress.detail}</Text> : null}
        </View>
      ))}
      {view.failure ? (
        <FadeIn testID="connection-failure" style={styles.failure}>
          <Text style={styles.detail}>
            {view.failure.lastOk ? `Último paso correcto: ${view.failure.lastOk}.` : 'No se completó ningún paso.'} Falló en: {view.failure.failedAt}.
          </Text>
          <Text testID="connection-failure-cause" style={styles.cause}>
            {view.failure.cause}
          </Text>
          {onRetry ? (
            <PressableScale testID="connection-retry" accessibilityRole="button" onPress={onRetry} style={styles.retry}>
              <Text style={styles.retryLabel}>Reintentar</Text>
            </PressableScale>
          ) : null}
        </FadeIn>
      ) : null}
    </View>
  );
}

function stateWord(s: StepState): string {
  return { done: 'hecho', active: 'en curso', failed: 'falló', pending: 'pendiente' }[s];
}

const styles = StyleSheet.create({
  panel: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
    gap: spacing.xs
  },
  title: { color: colors.fg, fontSize: typography.caption, marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  icon: { fontFamily: fonts.mono, fontSize: typography.caption, width: 16, textAlign: 'center' },
  label: { color: colors.fg, fontSize: typography.body },
  pending: { color: colors.muted },
  failed: { color: colors.danger },
  detail: { color: colors.muted, fontSize: typography.caption, flexShrink: 1 },
  failure: { marginTop: spacing.sm, gap: spacing.sm },
  cause: { color: colors.fg, fontSize: typography.body },
  retry: {
    minHeight: touch.minTarget,
    borderRadius: radii.sm,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center'
  },
  retryLabel: { color: colors.bg, fontSize: typography.body, fontFamily: fonts.mono }
});
